'use strict';
const log = require('../logger');

const express = require('express');
const store = require('../store');
const auth = require('../auth');
const discordClient = require('../discord-client');
const dd175 = require('../records/dd175');
const dd175Config = require('../records/dd175-config');
const { availableSquadrons, isController, isAdmin, maySeeAll } = require('../fp-shared');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

const router = express.Router();
const PLANS = 'flight plans';
const SETTINGS = 'flight plan settings';

const FP_MAX_LEGS = 20;
const FP_MAX_CREW = 50;

/* GET /api/flight-plans/config — public, returns config + isController for authed users */
router.get('/flight-plans/config', route(async (req, res) => {
  const squadrons = take(res, await availableSquadrons(), SETTINGS);
  if (squadrons === undefined) return;
  const config = take(res, await dd175Config.get(), SETTINGS);
  if (config === undefined) return;
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const payload = token ? auth.decodeJWT(token) : null;
  const isCtrl = payload ? await isController({ user: payload }) : false;
  const isAdm = payload ? isAdmin({ user: payload }) : false;
  const out = {
    controllerSquadron: config.controllerSquadron,
    availableSquadrons: squadrons,
    isController: isCtrl,
  };
  if (isAdm) out.notifyChannelId = config.notifyChannelId;
  res.json(out);
}));

/* PUT /api/flight-plans/config — admin only */
router.put('/flight-plans/config', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, route(async (req, res) => {
  const b = req.body || {};
  const sq = store.sanitizeStr(b.controllerSquadron, 64);
  const ch = store.sanitizeStr(b.notifyChannelId, 32).replace(/\D/g, ''); /* digits only */
  const sent = await dd175Config.set({ controllerSquadron: sq, notifyChannelId: ch });
  if (!sent.ok) return refuse(res, sent, SETTINGS);
  log.debug('[flight-plans] Controller squadron set to:', sq || '(none)');
  log.debug('[flight-plans] Notify channel set to:', ch || '(none)');
  res.json({ controllerSquadron: sent.result.controllerSquadron, notifyChannelId: sent.result.notifyChannelId });
}));

/* Send a submitted flight plan as a Discord embed to the configured notify channel */
async function sendFlightPlanToDiscord(plan) {
  if (!discordClient.DISCORD_BOT_TOKEN) {
    log.warn('[flight-plans] DISCORD_BOT_TOKEN not set — skipping Discord notify');
    return;
  }
  const { value: config } = await dd175Config.get();
  const chId = config && config.notifyChannelId;
  if (!chId) return;

  const legsText = (plan.legs || []).map((leg, i) =>
    'Leg ' + (i + 1) + ': ' + (leg.departure || '?') + ' → ' + (leg.destination || '?') +
    ' | ' + (leg.flightRules || '—') +
    ' | TAS ' + (leg.trueAirspeed || '—') +
    ' | ' + (leg.departureTime || '—') + 'Z' +
    ' | Alt ' + (leg.altitude || '—') +
    ' | ETE ' + (leg.ete || '—') +
    (leg.route ? '\n  ' + leg.route : '')
  ).join('\n');

  const crewText = (plan.crew || []).filter(c => c.nameInitials).map(c =>
    (c.rank ? c.rank + ' ' : '') + c.nameInitials +
    ' — ' + (c.dutyPosition || '—') +
    (c.orgStation ? ' / ' + c.orgStation : '') +
    (c.memberId ? ' (' + c.memberId + ')' : '')
  ).join('\n');

  const fields = [
    { name: '1. Date', value: plan.date || '—', inline: true },
    { name: '2. Call Sign', value: plan.callSign || '—', inline: true },
    { name: '3. Aircraft', value: plan.aircraftDesig || '—', inline: true },
    { name: '13. Rank/Honor Code', value: plan.rankHonorCode || '—', inline: true },
    { name: '14. Fuel on Board', value: plan.fuelOnBoard || '—', inline: true },
    { name: '15. Alt Airfield', value: plan.alternateAirfield || '—', inline: true },
    { name: '16. ETE to Altn', value: plan.eteToAlternate || '—', inline: true },
    { name: '17. NOTAMs', value: plan.notamsChecked ? '✅ Reviewed' : '—', inline: true },
    { name: '18. Weather', value: plan.weatherBrief || '—', inline: true },
    { name: '19. Wt & Balance', value: plan.weightBalance || '—', inline: true },
    { name: '20. A/C Serial / Unit / Station', value: plan.aircraftSerial || '—', inline: false },
  ];
  if (plan.remarks) fields.push({ name: '12. Remarks', value: plan.remarks.slice(0, 1024), inline: false });
  if (legsText) fields.push({ name: '9. Route of Flight', value: legsText.slice(0, 1024), inline: false });
  if (crewText) fields.push({ name: 'Crew / Passengers', value: crewText.slice(0, 1024), inline: false });

  const embed = {
    title: '✈️ Flight Plan FP-' + plan.id + ' — ' + (plan.callSign || ''),
    color: 0x2b6cb0,
    fields,
    timestamp: plan.submittedAt,
    footer: { text: 'Submitted by ' + (plan.submittedBy && plan.submittedBy.name ? plan.submittedBy.name : 'Unknown') + ' · ' + (plan.authority || '10 USC 8012 AND EO 9397') },
  };

  await discordClient.discordPost('/channels/' + chId + '/messages', { embeds: [embed] });
  log.debug('[flight-plans] FP-' + plan.id + ' posted to Discord channel ' + chId);
}

/* GET /api/flight-plans — returns all plans for admin/controller, own plans otherwise */
router.get('/flight-plans', auth.requireAuth, route(async (req, res) => {
  const answer = (await maySeeAll(req)) ? await dd175.list() : await dd175.forPilot(req.user.sub);
  const plans = take(res, answer, PLANS);
  if (plans !== undefined) res.json(plans);
}));

router.post('/flight-plans', writeOpsLimiter, auth.requireAuth, route(async (req, res) => {
  const b = req.body;
  if (!b || typeof b !== 'object') return res.status(400).json({ error: 'Invalid request body' });

  const date = store.sanitizeStr(b.date, 12);
  const callSign = store.sanitizeStr(b.callSign, 16);
  const aircraftDesig = store.sanitizeStr(b.aircraftDesig, 32);
  const authority = store.sanitizeStr(b.authority, 64);

  if (!date || !callSign || !aircraftDesig) {
    return res.status(400).json({ error: 'date, callSign, and aircraftDesig are required' });
  }

  if (!Array.isArray(b.legs) || !b.legs.length) {
    return res.status(400).json({ error: 'At least one route leg is required' });
  }
  if (b.legs.length > FP_MAX_LEGS) {
    return res.status(400).json({ error: 'Too many legs (max ' + FP_MAX_LEGS + ')' });
  }

  const legs = b.legs.map(leg => ({
    flightRules: store.sanitizeStr(leg.flightRules, 1),
    trueAirspeed: store.sanitizeStr(leg.trueAirspeed, 6),
    departure: store.sanitizeStr(leg.departure, 4),
    departureTime: store.sanitizeStr(leg.departureTime, 4),
    altitude: store.sanitizeStr(leg.altitude, 6),
    route: store.sanitizeStr(leg.route, 500),
    destination: store.sanitizeStr(leg.destination, 4),
    ete: store.sanitizeStr(leg.ete, 5),
  }));

  const crew = Array.isArray(b.crew) ? b.crew.slice(0, FP_MAX_CREW).map(c => ({
    dutyPosition: store.sanitizeStr(c.dutyPosition, 32),
    nameInitials: store.sanitizeStr(c.nameInitials, 32),
    rank: store.sanitizeStr(c.rank, 8),
    memberId: store.sanitizeStr(c.memberId, 32),
    orgStation: store.sanitizeStr(c.orgStation, 64),
  })) : [];

  const sent = await dd175.create({
    submittedBy: { sub: req.user.sub, name: req.user.name || req.user.sub },
    date,
    callSign,
    aircraftDesig,
    authority,
    legs,
    remarks: store.sanitizeStr(b.remarks, 1000),
    rankHonorCode: store.sanitizeStr(b.rankHonorCode, 32),
    fuelOnBoard: store.sanitizeStr(b.fuelOnBoard, 5),
    alternateAirfield: store.sanitizeStr(b.alternateAirfield, 4),
    eteToAlternate: store.sanitizeStr(b.eteToAlternate, 5),
    notamsChecked: Boolean(b.notamsChecked),
    weatherBrief: store.sanitizeStr(b.weatherBrief, 64),
    weightBalance: store.sanitizeStr(b.weightBalance, 64),
    aircraftSerial: store.sanitizeStr(b.aircraftSerial, 128),
    crew,
  });
  if (!sent.ok) return refuse(res, sent, PLANS);
  const plan = sent.result;
  log.debug('[flight-plans] Plan ' + plan.id + ' submitted by ' + plan.submittedBy.name);
  res.status(201).json(plan);

  sendFlightPlanToDiscord(plan).catch(err =>
    log.error('[flight-plans] Discord notify failed:', err.message)
  );
}));

router.patch('/flight-plans/:id/baseops', writeOpsLimiter, auth.requireAuth, route(async (req, res) => {
  if (!(await maySeeAll(req))) {
    return res.status(403).json({ error: 'Controller squadron or admin access required' });
  }
  const b = req.body || {};
  const sent = await dd175.setBaseOps(Number(req.params.id), {
    approvalSignature: store.sanitizeStr(b.approvalSignature, 64),
    actualDepartureTime: store.sanitizeStr(b.actualDepartureTime, 4),
    crewListAttached: Boolean(b.crewListAttached),
  });
  if (!sent.ok) return refuse(res, sent, PLANS);
  res.json(sent.result);
}));

router.delete('/flight-plans/:id', writeOpsLimiter, auth.requireAuth, route(async (req, res) => {
  const id = Number(req.params.id);
  const plan = take(res, await dd175.get(id), PLANS, { fresh: true });
  if (plan === undefined) return;
  const isOwner = Boolean(plan && plan.submittedBy && plan.submittedBy.sub === req.user.sub);
  if (plan && !isOwner && !(await maySeeAll(req))) {
    return res.status(403).json({ error: 'You can only delete your own flight plans' });
  }
  const sent = await dd175.remove(id);
  if (!sent.ok) return refuse(res, sent, PLANS);
  log.debug('[flight-plans] Plan ' + id + ' deleted by ' + (req.user.name || req.user.sub));
  res.json({ ok: true });
}));

module.exports = router;
