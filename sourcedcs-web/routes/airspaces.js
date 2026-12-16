'use strict';
/* /api/airspaces: every member reads the definitions, a booking admin changes
   them. The records are the SOT's, and so are their rules (records/airspaces.js). */
const express = require('express');
const auth = require('../auth');
const airspaces = require('../records/airspaces');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

const router = express.Router();
const WHAT = 'airspaces';
const admin = [writeOpsLimiter, auth.requireAuth, auth.requireBookingAdmin];

const actorOf = (req) => ({ sub: req.user.sub, name: req.user.name || req.user.sub });
const keyIn = (req) => req.params.theater + '/' + req.params.airspaceId;
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isVersion = (value) => Number.isInteger(value) && value >= 1;

/* The body holds what a change needs, or the answer is 400. */
function needs(...checks) {
  return (req, res, next) => {
    const body = req.body || {};
    if (checks.includes('record') && !isRecord(body.record)) return res.status(400).json({ error: 'record is required' });
    if (checks.includes('version') && !isVersion(body.version)) return res.status(400).json({ error: 'version is required' });
    next();
  };
}

router.get('/airspaces', auth.requireAuth, route(async (_req, res) => {
  const value = take(res, await airspaces.list(), WHAT);
  if (value !== undefined) res.json(value);
}));

router.post('/airspaces', admin, needs('record'), route(async (req, res) => {
  const { record } = req.body;
  const sent = await airspaces.create(record, actorOf(req));
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.status(201).json({ key: airspaces.keyOf(record), version: sent.result.version });
}));

router.put('/airspaces/:theater/:airspaceId', admin, needs('record', 'version'), route(async (req, res) => {
  const key = keyIn(req);
  const sent = await airspaces.replace(key, req.body.record, req.body.version, actorOf(req));
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.json({ key, version: sent.result.version });
}));

router.delete('/airspaces/:theater/:airspaceId', admin, needs('version'), route(async (req, res) => {
  const sent = await airspaces.remove(keyIn(req), req.body.version, actorOf(req));
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.json({ ok: true });
}));

module.exports = router;
