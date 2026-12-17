require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');

(async function run() {
  try {
    const mongoUri = process.env.MONGODB_ATLAS_URI || process.env.MONGODB_URI || 'mongodb://localhost:27017/portfolio';
    await mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true });
    console.log('✅ MongoDB connected');

    const email = process.env.ADMIN_EMAIL;
    const username = process.env.ADMIN_USERNAME || 'admin';
    const password = process.env.ADMIN_PASSWORD;
    if (!email || !password || password.length < 8) {
      throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 8 characters) before running this script.');
    }

    let user = await User.findOne({ email });
    if (user) {
      user.password = password;
      await user.save();
      console.log(`✅ Admin password reset: ${email}`);
    } else {
      user = await User.create({ email, username, password, role: 'admin', isActive: true });
      console.log(`✅ Admin created: ${email}`);
    }

    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('❌ Seed admin error:', err.message);
    process.exit(1);
  }
})();
