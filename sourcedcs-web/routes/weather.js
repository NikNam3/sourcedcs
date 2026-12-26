'use strict';
/* /api/weather. Public: the airports' reports and the area forecast
   (weather.fields), and nothing of the plan behind them, which would give away how
   the forecast turns out. Admins and squadron leads: the plan, and their change for the next restart. */
const crypto = require('crypto');
const express = require('express');
const auth = require('../auth');
const weather = require('../records/weather');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

const router = express.Router();
const WHAT = 'weather';
const admin = [writeOpsLimiter, auth.requireAuth, auth.requireBookingAdmin];
const orNull = (answer) => (answer.state === 'OK' ? answer.value : null);

router.get('/weather', route(async (_req, res) => {
  const answer = await weather.get('fields');
  const value = take(res, answer, WHAT);
  if (value !== undefined) res.json({ ...value, asOf: answer.asOf, old: Boolean(answer.old) });
}));

router.get('/weather/admin', admin, route(async (_req, res) => {
  const [plan, request, start, presets, fields] = await Promise.all(
    ['plan', 'request', 'start', 'cloud-presets', 'fields'].map(weather.get));
  const value = take(res, plan, WHAT);
  if (value === undefined) return;
  res.json({
    plan: value,
    request: orNull(request),
    start: orNull(start),
    presets: (orNull(presets) || []).map(({ key, record }) => ({
      key, baseMinM: record.baseMinM ?? null, baseMaxM: record.baseMaxM ?? null,
      covers: record.layers.map(layer => layer.cover), precipitation: record.precipitation,
    })),
    tafs: Object.fromEntries(Object.entries(orNull(fields)?.fields ?? {}).map(([icao, field]) => [icao, field.taf ?? null])),
  });
}));

router.post('/weather/request', admin, route(async (req, res) => {
  const { kind, weather: values, start } = req.body || {};
  const request = { id: crypto.randomUUID(), kind, ...(kind === 'SET' ? { weather: values, start: start ?? null } : {}) };
  const sent = await weather.set('request', request, { sub: req.user.sub, name: req.user.name || req.user.sub });
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.status(201).json({ id: request.id });
}));

module.exports = router;
