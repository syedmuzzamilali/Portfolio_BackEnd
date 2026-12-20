const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const UserSchema = new mongoose.Schema({
  username: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false },
  role: { type: String, default: 'admin' },
  isActive: { type: Boolean, default: true },
  lastLogin: Date,
  authVersion: { type: String, default: null }
}, { strict: false, timestamps: true, optimisticConcurrency: true });

UserSchema.pre('save', async function() {
  if (this.isModified('password')) {
    this.password = await bcrypt.hash(this.password, 12);
    this.authVersion = randomUUID();
  }
});

UserSchema.methods.comparePassword = async function(password) {
  // Existing plaintext credentials must be reset with the admin seed script.
  if (typeof this.password !== 'string' || !/^\$2[aby]\$/.test(this.password)) return false;
  return bcrypt.compare(password, this.password);
};

module.exports = mongoose.models.User || mongoose.model('User', UserSchema);
