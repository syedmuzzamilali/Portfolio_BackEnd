const mongoose = require('mongoose');

const AuthSessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  authVersion: { type: String, default: null },
  expiresAt: { type: Date, required: true, expires: 0 }
});

module.exports = mongoose.model('AuthSession', AuthSessionSchema);
