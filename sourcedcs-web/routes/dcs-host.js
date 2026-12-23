'use strict';
/* /api/dcs-host: what the machine DCS runs on asks for before a start
   (tools/dcs-host/prepare-mission.ps1). It gets the weather package as the SOT
   holds it, however old, and reports what it started with. */
const express = require('express');
const { requireServiceToken } = require('../service-token');
const weather = require('../records/weather');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

const router = express.Router();
const host = [writeOpsLimiter, requireServiceToken('DCS host token', () => process.env.DCS_HOST_TOKEN)];
const HOST_ACTOR = { sub: null, name: 'DCS host' };

router.get('/dcs-host/mission', host, route(async (_req, res) => {
  const value = take(res, await weather.get('package'), 'weather package');
  if (value !== undefined) res.json(value);
}));

router.post('/dcs-host/start', host, route(async (req, res) => {
  const sent = await weather.set('start', req.body, HOST_ACTOR);
  if (!sent.ok) return refuse(res, sent, 'weather start');
  res.json({ ok: true });
}));

module.exports = router;
