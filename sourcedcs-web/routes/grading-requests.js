'use strict';
const log = require('../logger');

const express = require('express');
const store = require('../store');
const auth = require('../auth');
const discordClient = require('../discord-client');
const gradingRequests = require('../records/grading-requests');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

const router = express.Router();
const WHAT = 'grading requests';

const MAX_MODULE_TITLE_LEN = 128;
const MAX_PILOT_NAME_LEN = 64;
const MAX_PILOT_CALLSIGN_LEN = 32;

/* Build the Discord embed for a grading request (used for both POST and PATCH) */
function buildGradingEmbed(request) {
  const pilot = request.pilot_callsign || request.pilot_name || request.pilot_id;
  const module = request.module_title || request.module_id || '—';
  const claimed = request.status === 'claimed';

  const color = claimed ? 0x57f287 : 0xf0a500; /* green if claimed, amber if open */
  const status = claimed
    ? '✅  Claimed by **' + (request.claimed_by_name || '—') + '**'
    : '🟡  Open — awaiting instructor';

  return {
    title: '🎯 Grading Request',
    color,
    fields: [
      { name: 'Pilot', value: pilot, inline: true },
      { name: 'Module', value: module, inline: true },
      { name: 'Status', value: status, inline: false },
    ],
    timestamp: request.requested_at,
    footer: { text: 'Request ID: ' + request.id },
  };
}

/* Post a new grading request to Discord; returns the Discord message ID or null */
async function sendGradingRequestToDiscord(request) {
  if (!discordClient.DISCORD_BOT_TOKEN) {
    log.warn('[grading] DISCORD_BOT_TOKEN not set — cannot post grading request to Discord');
    return null;
  }
  if (!discordClient.GRADING_CHANNEL_ID) {
    log.warn('[grading] GRADING_CHANNEL_ID not set — skipping Discord notification');
    return null;
  }
  const msg = await discordClient.discordPost('/channels/' + discordClient.GRADING_CHANNEL_ID + '/messages', { embeds: [buildGradingEmbed(request)] });
  log.debug('[grading] Request ' + request.id + ' posted to Discord channel ' + discordClient.GRADING_CHANNEL_ID);
  return msg && msg.id ? msg.id : null;
}

/* Edit an existing Discord message to reflect the current request state */
async function updateGradingRequestOnDiscord(request) {
  if (!discordClient.DISCORD_BOT_TOKEN || !discordClient.GRADING_CHANNEL_ID || !request.discord_message_id) return;
  await discordClient.discordPatch(
    '/channels/' + discordClient.GRADING_CHANNEL_ID + '/messages/' + request.discord_message_id,
    { embeds: [buildGradingEmbed(request)] }
  );
  log.debug('[grading] Request ' + request.id + ' Discord message updated');
}

/* ── Grading Requests ── */
router.get('/grading-requests', auth.requireAuth, route(async (req, res) => {
  const answer = auth.isSkillAdminUser(req) ? await gradingRequests.list() : await gradingRequests.forPilot(req.user.sub);
  const list = take(res, answer, WHAT);
  if (list !== undefined) res.json(list);
}));

router.post('/grading-requests', writeOpsLimiter, auth.requireAuth, route(async (req, res) => {
  const sub = req.user.sub;
  if (!sub) return res.status(401).json({ error: 'User sub claim missing from token' });

  const rawName = req.user.name || req.user.preferred_username || sub || '';
  const callsign = store.parseCallsign(rawName) || rawName;

  const sent = await gradingRequests.create({
    pilot_id: sub,
    pilot_name: store.sanitizeStr(rawName, MAX_PILOT_NAME_LEN),
    pilot_callsign: store.sanitizeStr(callsign, MAX_PILOT_CALLSIGN_LEN),
    module_id: store.sanitizeStr(req.body.module_id || '', 64) || null,
    module_title: store.sanitizeStr(req.body.module_title || '', MAX_MODULE_TITLE_LEN) || null,
  });
  if (!sent.ok) return refuse(res, sent, WHAT);

  /* Await Discord so the message ID is included in the 201 response */
  res.status(201).json(await postToDiscord(sent.result));
}));

/* The request with its Discord message id, or as it was when the post failed. An id
   that could not be stored is only logged. */
async function postToDiscord(request) {
  try {
    const msgId = await sendGradingRequestToDiscord(request);
    if (!msgId) return request;
    const sent = await gradingRequests.setMessageId(request.id, msgId);
    if (!sent.ok) log.error('[grading] Discord message id of request ' + request.id + ' not kept:', sent.error);
    return { ...request, discord_message_id: msgId };
  } catch (err) {
    log.error('[grading] Discord post failed:', err.message);
    return request;
  }
}

router.put('/grading-requests/:id/claim', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const graderName = req.user.name || req.user.preferred_username || req.user.sub || '';
  const sent = await gradingRequests.claim(Number(req.params.id), {
    sub: req.user.sub,
    name: store.sanitizeStr(graderName, MAX_PILOT_NAME_LEN),
  });
  if (!sent.ok) return refuse(res, sent, WHAT);

  /* Update Discord message to show claimed state */
  updateGradingRequestOnDiscord(sent.result).catch(err => {
    log.error('[grading] Discord message update (claim) failed:', err.message);
  });

  res.json(sent.result);
}));

router.put('/grading-requests/:id/unclaim', writeOpsLimiter, auth.requireAuth, auth.requireSkillAdmin, route(async (req, res) => {
  const id = Number(req.params.id);
  const request = take(res, await gradingRequests.get(id), WHAT, { fresh: true });
  if (request === undefined) return;
  if (request && request.status === 'claimed' && request.claimed_by !== req.user.sub) {
    return res.status(403).json({ error: 'Only the person who claimed this request can unclaim it' });
  }

  const sent = await gradingRequests.unclaim(id);
  if (!sent.ok) return refuse(res, sent, WHAT);

  /* Update Discord message to show open state again */
  updateGradingRequestOnDiscord(sent.result).catch(err => {
    log.error('[grading] Discord message update (unclaim) failed:', err.message);
  });

  res.json(sent.result);
}));

router.delete('/grading-requests/:id', writeOpsLimiter, auth.requireAuth, route(async (req, res) => {
  const id = Number(req.params.id);
  const request = take(res, await gradingRequests.get(id), WHAT, { fresh: true });
  if (request === undefined) return;
  if (request && !auth.isSkillAdminUser(req) && request.pilot_id !== req.user.sub) {
    return res.status(403).json({ error: 'You can only delete your own grading requests' });
  }

  const sent = await gradingRequests.remove(id);
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.json({ ok: true });

  /* Delete the Discord message after responding */
  const msgId = request && request.discord_message_id;
  if (msgId && discordClient.DISCORD_BOT_TOKEN && discordClient.GRADING_CHANNEL_ID) {
    discordClient.discordDelete('/channels/' + discordClient.GRADING_CHANNEL_ID + '/messages/' + msgId).catch(err => {
      log.error('[grading] Discord message delete failed:', err.message);
    });
  }
}));

module.exports = router;
