const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const AuthSession = require('../models/AuthSession');
const User = require('../models/User');

const SESSION_SECONDS = 7 * 24 * 60 * 60;

async function createSession(user) {
  const sessionId = new mongoose.Types.ObjectId();
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const token = jwt.sign({ userId: String(user._id), exp: expires }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    jwtid: String(sessionId)
  });

  await AuthSession.create({
    _id: sessionId,
    userId: user._id,
    authVersion: user.authVersion,
    expiresAt: new Date(expires * 1000)
  });
  return token;
}

async function getSession(authorization) {
  if (!authorization?.startsWith('Bearer ')) return null;
  let claims;
  try {
    claims = jwt.verify(authorization.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return null;
    throw error;
  }

  if (!mongoose.isObjectIdOrHexString(claims?.jti) || !mongoose.isObjectIdOrHexString(claims?.userId)) return null;
  const session = await AuthSession.findOne({
    _id: claims.jti,
    userId: claims.userId,
    expiresAt: { $gt: new Date() }
  }).lean();
  if (!session) return null;

  const user = await User.findById(session.userId);
  if (!user?.isActive || (user.authVersion ?? null) !== (session.authVersion ?? null)) return null;
  return { user, sessionId: session._id };
}

async function auth(req, res, next) {
  if (req.user && req.sessionId) return next();
  try {
    const session = await getSession(req.headers.authorization);
    if (!session) {
      return res.status(401).json({ message: 'Sign in to continue.', code: 'INVALID_SESSION' });
    }
    req.user = session.user;
    req.sessionId = session.sessionId;
    next();
  } catch (error) {
    next(error);
  }
}

function adminOnly(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ message: 'Sign in to continue.', code: 'AUTH_REQUIRED' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Admin privileges required.', code: 'ADMIN_REQUIRED' });
  }
  next();
}

module.exports = { auth, adminOnly, createSession, getSession };
