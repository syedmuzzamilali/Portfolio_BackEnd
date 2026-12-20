const express = require('express');
const rateLimit = require('express-rate-limit');
const AuthSession = require('../models/AuthSession');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { auth, adminOnly, createSession } = require('../middleware/auth');

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { message: 'Too many sign-in attempts. Try again later.' }
});

const newPassword = field => body(field).isString().isLength({ min: 8 })
  .custom(value => Buffer.byteLength(value) <= 72)
  .withMessage('Use at least 8 characters and at most 72 bytes.');

function publicProfile(user) {
  const { _id, username, email, role, lastLogin } = user;
  return { _id, username, email, role, lastLogin };
}

// Register admin user (one-time setup)
router.post('/register', auth, adminOnly, [
  body('username').trim().isLength({ min: 3 }).withMessage('Username must be at least 3 characters'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
  newPassword('password')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { username, email, password } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ $or: [{ email }, { username }] });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists' });
    }

    // Create new user
    const user = new User({ username, email, password, role: 'admin', isActive: true });
    await user.save();

    // Generate token
    const token = await createSession(user);

    res.status(201).json({
      message: 'Admin user created successfully',
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Login
router.post('/login', loginLimiter, [
  body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
  body('password').isString().notEmpty().withMessage('Password required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password } = req.body;

    // Find user
    const user = await User.findOne({ email }).select('+password');
    if (!user?.isActive || user.role !== 'admin') {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    // Check password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const lastLogin = new Date();
    const activeUser = await User.updateOne(
      { _id: user._id, authVersion: user.authVersion, isActive: true, role: 'admin' },
      { $max: { lastLogin } }
    );
    if (!activeUser.matchedCount) return res.status(401).json({ message: 'Invalid credentials' });
    const token = await createSession(user);

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        lastLogin
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/logout', auth, async (req, res, next) => {
  try {
    await AuthSession.deleteOne({ _id: req.sessionId });
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

router.get('/profile', auth, (req, res) => {
  res.json({ user: publicProfile(req.user) });
});

// Update profile
router.put('/profile', auth, [
  body('username').optional().trim().isLength({ min: 3 }).withMessage('Username must be at least 3 characters'),
  body('email').optional().isEmail().normalizeEmail().withMessage('Valid email required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { username, email } = req.body;
    const user = req.user;

    // Check if new email/username is already taken
    if (email && email !== user.email) {
      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(400).json({ message: 'Email already in use' });
      }
      user.email = email;
    }

    if (username && username !== user.username) {
      const existingUser = await User.findOne({ username });
      if (existingUser) {
        return res.status(400).json({ message: 'Username already in use' });
      }
      user.username = username;
    }

    await user.save();
    res.json({ message: 'Profile updated successfully', user: publicProfile(user) });
  } catch (error) {
    if (error.name === 'VersionError') return res.status(409).json({ message: 'Account changed in another session. Try again.' });
    console.error('Profile update error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Change password
router.put('/change-password', auth, [
  body('currentPassword').isString().notEmpty().withMessage('Current password required'),
  newPassword('newPassword')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { currentPassword, newPassword } = req.body;
    const user = await User.findById(req.user._id).select('+password');

    if (!user || user.authVersion !== req.user.authVersion) {
      return res.status(401).json({ message: 'Sign in again to change your password.' });
    }

    // Verify current password
    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    // Update password
    user.password = newPassword;
    await user.save();

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    if (error.name === 'VersionError') return res.status(409).json({ message: 'Account changed in another session. Try again.' });
    console.error('Password change error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;