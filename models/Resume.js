const mongoose = require('mongoose');

const ResumeSchema = new mongoose.Schema({
  title: String,
  type: String,
  description: String,
  version: String,
  fileName: String,
  originalName: String,
  mimeType: String,
  fileExtension: String,
  size: Number,
  url: String,
  publicId: String,
  tags: [String],
  isActive: { type: Boolean, default: true },
  isDefault: { type: Boolean, default: false },
  downloadCount: { type: Number, default: 0 },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { strict: false, timestamps: true });

module.exports = mongoose.model('Resume', ResumeSchema, 'resumes');
