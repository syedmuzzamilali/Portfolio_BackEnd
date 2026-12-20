const express = require('express')
const Setting = require('../models/Setting')
const { auth, adminOnly, getSession } = require('../middleware/auth')

const router = express.Router()

// Get settings (public read-only route)
router.get('/', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store')
    const settings = await Setting.findOne({ key: 'site' }).lean()
    if (!settings) return res.json({ message: 'No settings found', settings: null })

    const session = await getSession(req.headers.authorization)
    if (session?.user.role === 'admin') return res.json({ settings })

    // Public view - exclude sensitive fields
    const publicFields = {
      site: settings.site,
      appearance: settings.appearance,
      seo: settings.seo
    }
    res.json({ settings: publicFields })
  } catch (err) {
    console.error('Error fetching settings:', err && err.message)
    res.status(500).json({ message: 'Failed to fetch settings', error: err && err.message })
  }
})

// Update settings (admin-only)
router.post('/', auth, adminOnly, async (req, res) => {
  try {
    const updates = {}
    for (const [path] of Object.entries(Setting.schema.paths)) {
      const [section, field] = path.split('.')
      if (field && Object.hasOwn(req.body[section] || {}, field)) {
        updates[path] = req.body[section][field]
      }
    }
    const opts = { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    const updated = await Setting.findOneAndUpdate({ key: 'site' }, { $set: updates }, opts).lean()
    res.json({ message: 'Settings updated', settings: updated })
  } catch (err) {
    console.error('Error saving settings:', err && err.message)
    res.status(500).json({ message: 'Failed to save settings', error: err && err.message })
  }
})

module.exports = router
