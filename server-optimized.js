const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const mongoSanitize = require('express-mongo-sanitize');
const xss = require('xss-clean');
const hpp = require('hpp');
require('dotenv').config();

const app = express();
if (process.env.NODE_ENV === 'production' && (process.env.JWT_SECRET?.length ?? 0) < 32) {
  throw new Error('Set JWT_SECRET to at least 32 characters.');
}
const trustedProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0);
if (!Number.isSafeInteger(trustedProxyHops) || trustedProxyHops < 0) {
  throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.');
}
app.set('trust proxy', trustedProxyHops);

// ========================================
// DATABASE CONNECTION
// ========================================
const rawUri = process.env.MONGODB_ATLAS_URI || process.env.MONGODB_URI || 'mongodb://localhost:27017/portfolio';

// Mask URI for logs (don't print credentials)
function maskUri(uri) {
  try {
    const u = new URL(uri.replace('mongodb+srv://', 'http://'));
    const host = u.host || u.hostname;
    return `${u.protocol}//${host}`;
  } catch (e) {
    return 'mongodb://<masked-host>';
  }
}

const masked = maskUri(rawUri);
console.log(`🔗 Attempting MongoDB connection to ${masked}`);

const connectWithRetry = (uri, retries = 3, delayMs = 3000) => {
  return mongoose.connect(uri, { useNewUrlParser: true, useUnifiedTopology: true })
    .then(() => console.log('✅ MongoDB connected successfully'))
    .catch(err => {
      console.error('❌ MongoDB connection error:', err && err.message);
      if (retries > 0) {
        console.log(`Retrying connection in ${delayMs}ms... (${retries} retries left)`);
        return new Promise(resolve => setTimeout(resolve, delayMs)).then(() => connectWithRetry(uri, retries - 1, delayMs));
      }
      console.error('All MongoDB connection retries failed. Exiting...');
      process.exit(1);
    });
};

const dbConnectPromise = connectWithRetry(rawUri);

// After DB connects, ensure a default settings document exists
dbConnectPromise.then(async () => {
  try {
    const Setting = require('./models/Setting')
    const existing = await Setting.findOne({ key: 'site' })
    if (!existing) {
      await Setting.create({ key: 'site' })
      console.log('✅ Default site settings created')
    }
  } catch (err) {
    console.debug('Failed to ensure default settings:', err && err.message)
  }
}).catch(() => {})

// ========================================
// MIDDLEWARE
// ========================================

// Security middleware
app.use(helmet({
  hsts: {
    maxAge: 31536000, // 1 year
    includeSubDomains: true,
    preload: true
  }
}));

// Parse multiple frontend URLs from environment variable
const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:3000,http://127.0.0.1:3000')
  .split(',')
  .map(url => url.trim());

app.use(cors({
  origin: function(origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    
    if (allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(Object.assign(new Error('Origin is not allowed.'), { code: 'ORIGIN_DENIED' }));
    }
  },
  credentials: true
}));

// Rate limiting
const RATE_LIMIT_DISABLED = String(process.env.RATE_LIMIT_DISABLED || '').toLowerCase() === 'true';
if (!RATE_LIMIT_DISABLED) {
    const limiter = rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      max: 1000, // Five administrators on the same network share this budget
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req, res) => {
        if (req.method === 'OPTIONS') return true;
        return false;
      },
      message: 'Too many requests from this IP, please try again later.'
  });
    app.use('/api/', limiter);
}

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Data sanitization
app.use(mongoSanitize());
app.use(xss());
app.use(hpp());

const { auth, adminOnly } = require('./middleware/auth');
const routes = {
  about: require('./routes/about'),
  categories: require('./routes/categories'),
  certifications: require('./routes/certifications'),
  contact: require('./routes/contact'),
  education: require('./routes/education'),
  experience: require('./routes/experience'),
  github: require('./routes/github'),
  hero: require('./routes/hero'),
  institutes: require('./routes/institutes'),
  projects: require('./routes/projects'),
  resumes: require('./routes/resumes'),
  screenshot: require('./routes/screenshot'),
  settings: require('./routes/settings'),
  skills: require('./routes/skills'),
  upload: require('./routes/upload')
};

app.use('/api/v1/auth', require('./routes/auth'));
app.get('/api/v1/admin/overview', auth, adminOnly, require('./routes/adminOverview'));
for (const [name, router] of Object.entries(routes)) {
  app.use(`/api/v1/${name}`, router);
  app.use(`/api/v1/admin/${name}`, auth, adminOnly, router);
  app.use(`/api/v1/public/${name}`, (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    res.status(403).json({ message: 'Public read-only endpoint' });
  }, router);
}

// ========================================
// HEALTH CHECK
// ========================================
app.get('/api/v1/health', (req, res) => {
  res.json({ status: 'healthy', timestamp: new Date(), uptime: process.uptime(), version: '1.0.0' });
});

app.get('/api/v1/ready', (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'unavailable' });
});

// Minimal health endpoint for container orchestrators / Docker
app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));

// ERROR HANDLING
app.use((err, req, res, next) => {
  if (err.code === 'ORIGIN_DENIED') return res.status(403).json({ message: err.message });
  if (err.code === 'CERTIFICATE_FORMAT') return res.status(415).json({ message: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON.' });
  if (err.type === 'entity.too.large' || err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ message: 'Upload is too large.' });
  }
  if (err instanceof require('multer').MulterError) return res.status(400).json({ message: err.message });
  console.error('Error:', err);
  res.status(500).json({ error: 'Internal server error', code: 'INTERNAL_ERROR' });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ error: 'Route not found', code: 'ROUTE_NOT_FOUND' });
});

// SERVER START
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log('🚀 Optimized API Server running on port', PORT);
  // Auto-start email watching if email is configured
  if (process.env.EMAIL_USER && process.env.EMAIL_PASS && process.env.CONTACT_DISABLE_EMAIL !== 'true') {
    setTimeout(async () => {
      try {
        const { startEmailWatch } = require('./utils/emailFetcher');
        await startEmailWatch();
        console.log('📧 Email watch started automatically');
      } catch (err) {
        console.log('ℹ️  Email watch not started:', err && err.message);
      }
    }, 10000); // Start after 10 seconds to let DB connect
  }
});

module.exports = app;
