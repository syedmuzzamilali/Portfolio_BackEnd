const express = require('express');
const router = express.Router();

// Arbitrary browser navigation exposes the server's internal network.
router.get('/', (req, res) => res.status(410).json({ message: 'Live screenshots are unavailable. Use a saved project screenshot.' }));
module.exports = router;
