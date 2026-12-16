'use strict';
const log = require('../logger');

/* DD Form 1801 (ICAO IFR Flight Plan). The notify channel and who
   may see every plan are the DD 175's (fp-shared.js). */

const express = require('express');
const auth = require('../auth');
const discordClient = require('../discord-client');
const dd175Config = require('../records/dd175-config');
const { maySeeAll } = require('../fp-shared');
const { getSot } = require('../sot');
const { route } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

/* The plans live in the SOT (docs/wip/DES-SSOT-P04.md section 5.2). The SOT
   sanitises the fields, keeps a callsign unique among active plans and
   expires old ones; this file keeps only the checks that need our users. */
const DOMAIN = 'flight-plans';
const ITEM = 'dd1801';
const UNAVAILABLE = { error: 'flight plans unavailable' };

const router = express.Router();

const actorOf = (req) => ({ sub: req.user.sub, name: req.user.name || req.user.sub });
const isOwner = (req, plan) => Boolean(plan.submittedBy && plan.submittedBy.sub === req.user.sub);

/* The SOT's list, or null when it has none to give (NONE, or no SOT). */
async function readPlans() {
  const sot = getSot();
  if (!sot) return null;
  const answer = await sot.get(DOMAIN, ITEM);
  if (answer.state !== 'OK' || !Array.isArray(answer.value)) {
    if (answer.state !== 'OK') log.warn('[fpl1801] SOT has no plans to give: ' + answer.reason);
    return null;
  }
  return { plans: answer.value, old: answer.old === true, asOf: answer.asOf };
}

/* A send's refusal as our answer: the statuses in `pass` go through with the
   SOT's error (a 400's field message when it gave one), anything else
   (unreachable included) is 503. */
function refuse(res, result, pass) {
  if (pass.includes(result.status)) return res.status(result.status).json({ error: result.detail ?? result.error });
  log.warn('[fpl1801] SOT send failed: ' + result.status + ' ' + result.error);
  return res.status(503).json(UNAVAILABLE);
}

/* Send a plain-text FPL message to the configured notify channel */
async function sendFpl1801ToDiscord(plan) {
  if (!discordClient.DISCORD_BOT_TOKEN) return;
  const { value: config } = await dd175Config.get();
  const chId = config && config.notifyChannelId;
  if (!chId) return;
  const msg = (plan.fplMessage || '').trim();
  if (!msg) return;
  await discordClient.discordPost('/channels/' + chId + '/messages', { content: '```\n' + msg + '\n```' });
  log.debug('[fpl1801] FPL-' + plan.id + ' posted to Discord channel ' + chId);
}

/* GET /api/fpl1801: {plans, state: 'OK' | 'OLD', asOf}; OLD is the last
   answer while the SOT cannot be reached. */
router.get('/fpl1801', auth.requireAuth, route(async (req, res) => {
  const read = await readPlans();
  if (!read) return res.status(503).json(UNAVAILABLE);
  const plans = (await maySeeAll(req)) ? read.plans : read.plans.filter(fp => isOwner(req, fp));
  res.json({ plans, state: read.old ? 'OLD' : 'OK', asOf: read.asOf });
}));

/* POST /api/fpl1801 */
router.post('/fpl1801', writeOpsLimiter, auth.requireAuth, route(async (req, res) => {
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return res.status(400).json({ error: 'Invalid request body' });
  const sot = getSot();
  if (!sot) return res.status(503).json(UNAVAILABLE);

  /* The SOT assigns id, submittedAt and status. */
  const { id: _id, submittedAt: _at, status: _status, ...fields } = b;
  const actor = actorOf(req);
  const sent = await sot.send(DOMAIN, ITEM, { op: 'file', plan: { ...fields, submittedBy: actor } }, actor);
  if (!sent.ok) return refuse(res, sent, [400, 409]);

  const id = sent.result && sent.result.id;
  const read = await readPlans();
  const plan = read && read.plans.find(fp => fp.id === id);
  log.debug('[fpl1801] Plan ' + id + ' submitted by ' + actor.name);
  /* Filed, but the re-read does not show it yet: the id and callsign only, and no notice. */
  if (!plan) return res.status(201).json({ id, aircraftId: typeof fields.aircraftId === 'string' ? fields.aircraftId : undefined });
  res.status(201).json(plan);

  sendFpl1801ToDiscord(plan).catch(err =>
    log.error('[fpl1801] Discord notify failed:', err.message)
  );
}));

/* PUT /api/fpl1801/:id: amend the plan in one SOT change (DES-V26 section 3),
   so it keeps its id and is never a delete and a new filing. The owner rule
   is DELETE's. The filer stays the plan's (the SOT keeps the stored one). */
router.put('/fpl1801/:id', writeOpsLimiter, auth.requireAuth, route(async (req, res) => {
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return res.status(400).json({ error: 'Invalid request body' });
  const id = Number(req.params.id);
  const read = await readPlans();
  if (!read || read.old) return res.status(503).json(UNAVAILABLE);
  const current = read.plans.find(fp => fp.id === id);
  if (!current) return res.status(404).json({ error: 'Flight plan not found' });
  if (!isOwner(req, current) && !(await maySeeAll(req))) return res.status(403).json({ error: 'Access denied' });

  const { id: _id, submittedAt: _at, status: _status, amendedAt: _amended, ...fields } = b;
  const actor = actorOf(req);
  const body = { op: 'amend', id, plan: { ...fields, submittedBy: current.submittedBy } };
  const sent = await getSot().send(DOMAIN, ITEM, body, actor);
  if (!sent.ok) return refuse(res, sent, [400, 404, 409]);
  log.debug('[fpl1801] Plan ' + id + ' amended by ' + actor.name);

  const after = await readPlans();
  const plan = after && after.plans.find(fp => fp.id === id);
  res.json(plan || { id, aircraftId: typeof fields.aircraftId === 'string' ? fields.aircraftId : undefined });
}));

/* DELETE /api/fpl1801/:id */
router.delete('/fpl1801/:id', writeOpsLimiter, auth.requireAuth, route(async (req, res) => {
  const id = Number(req.params.id);
  const read = await readPlans();
  if (!read || read.old) return res.status(503).json(UNAVAILABLE);
  const plan = read.plans.find(fp => fp.id === id);
  if (!plan) return res.status(404).json({ error: 'Flight plan not found' });
  if (!isOwner(req, plan) && !(await maySeeAll(req))) return res.status(403).json({ error: 'Access denied' });

  const sent = await getSot().send(DOMAIN, ITEM, { op: 'delete', id }, actorOf(req));
  /* 409: the SOT keeps an active plan (ATC closes or cancels it, AIM 5-1-15). */
  if (!sent.ok) return refuse(res, sent, [404, 409]);
  log.debug('[fpl1801] Plan ' + id + ' deleted by ' + (req.user.name || req.user.sub));
  res.json({ ok: true });
}));

module.exports = router;
