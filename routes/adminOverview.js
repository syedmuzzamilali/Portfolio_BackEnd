const Project = require('../models/Project');
const Skill = require('../models/Skill');
const Certification = require('../models/Certification');
const Contact = require('../models/Contact');

module.exports = async function adminOverview(req, res, next) {
  try {
    const [projects, skills, certifications, unread, recent] = await Promise.all([
      Project.countDocuments(),
      Skill.countDocuments(),
      Certification.countDocuments(),
      Contact.countDocuments({ isRead: false }),
      Contact.find().sort({ createdAt: -1 }).limit(5).select('name subject isRead createdAt').lean()
    ]);

    res.set('Cache-Control', 'no-store');
    res.json({ projects, skills, certifications, unread, recent });
  } catch (error) {
    next(error);
  }
};
