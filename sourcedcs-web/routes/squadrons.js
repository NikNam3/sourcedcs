'use strict';

const express = require('express');
const store = require('../store');
const auth = require('../auth');
const squadrons = require('../records/squadrons');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

const router = express.Router();
const WHAT = 'squadrons';

/* ── Squadrons (public read, admin write) ── */
router.get('/squadrons', route(async (_req, res) => {
  const list = take(res, await squadrons.list(), WHAT);
  if (list !== undefined) res.json(list);
}));

router.get('/squadrons/:id', route(async (req, res) => {
  const squadron = take(res, await squadrons.get(req.params.id), WHAT);
  if (squadron === undefined) return;
  if (!squadron) return res.status(404).json({ error: 'Squadron not found' });
  res.json(squadron);
}));

router.put('/squadrons/:id', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, route(async (req, res) => {
  const sent = await squadrons.update(req.params.id, req.body);
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.json(sent.result);
}));

router.post('/squadrons', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, route(async (req, res) => {
  const { id, designator, name, airframe, tags, shortDesc, fullDesc, image } = req.body;
  if (!id || !designator || !name) return res.status(400).json({ error: 'id, designator and name are required' });
  const sent = await squadrons.create({
    id: store.sanitizeStr(id, 16),
    designator: store.sanitizeStr(designator, 16),
    name: store.sanitizeStr(name, 32),
    airframe: store.sanitizeStr(airframe, 64),
    tags: Array.isArray(tags) ? tags.map(t => store.sanitizeStr(t, 16)) : [],
    shortDesc: store.sanitizeStr(shortDesc, 500),
    fullDesc: store.sanitizeStr(fullDesc, 2000),
    image: store.sanitizeStr(image, 256),
  });
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.status(201).json(sent.result);
}));

router.delete('/squadrons/:id', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, route(async (req, res) => {
  const sent = await squadrons.remove(req.params.id);
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.json({ ok: true });
}));

module.exports = router;
