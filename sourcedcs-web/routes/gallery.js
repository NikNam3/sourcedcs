'use strict';

const express = require('express');
const path = require('path');
const fs = require('fs');
const store = require('../store');
const auth = require('../auth');
const gallery = require('../records/gallery');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

const router = express.Router();
const WHAT = 'gallery';

/* ── Gallery (public read, admin write + image upload) ── */
const MAX_GALLERY_SRC_LEN = 512;
const MAX_GALLERY_TEXT_LEN = 200;
const MAX_GALLERY_ITEMS = 100;

const notSaved = (sent) => (sent.status === 500 ? { ...sent, error: 'Failed to save gallery: ' + sent.error } : sent);

router.get('/gallery', route(async (_req, res) => {
  const items = take(res, await gallery.list(), WHAT);
  if (items !== undefined) res.json(items);
}));

router.put('/gallery', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, route(async (req, res) => {
  if (!Array.isArray(req.body)) return res.status(400).json({ error: 'Expected array' });
  if (req.body.length > MAX_GALLERY_ITEMS) return res.status(400).json({ error: 'Too many gallery items' });
  const sent = await gallery.replace(req.body.map(s => ({
    src: store.sanitizeStr(s.src, MAX_GALLERY_SRC_LEN),
    alt: store.sanitizeStr(s.alt, MAX_GALLERY_TEXT_LEN),
    caption: store.sanitizeStr(s.caption, MAX_GALLERY_TEXT_LEN),
  })));
  if (!sent.ok) return refuse(res, notSaved(sent), WHAT);
  res.json(sent.result);
}));

router.post('/gallery/upload', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, store.upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No image file provided' });
  res.json({ src: '/gallery-uploads/' + req.file.filename });
});

router.delete('/gallery/:idx', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, route(async (req, res) => {
  const sent = await gallery.removeAt(parseInt(req.params.idx, 10));
  if (!sent.ok) return refuse(res, notSaved(sent), WHAT);
  const removed = sent.result;
  /* Clean up uploaded file from the volume (ignore public static assets) */
  if (removed.src && removed.src.startsWith('/gallery-uploads/')) {
    const filename = path.basename(removed.src);
    /* Guard against path traversal */
    if (filename && !filename.includes('/') && !filename.includes('..')) {
      const filepath = path.join(store.UPLOADS_DIR, filename);
      try { if (fs.existsSync(filepath)) fs.unlinkSync(filepath); } catch { /* ignore */ }
    }
  }
  res.json({ ok: true });
}));

module.exports = router;
