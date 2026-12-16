'use strict';
const log = require('../logger');

const express = require('express');
const store = require('../store');
const auth = require('../auth');
const events = require('../records/events');
const discordClient = require('../discord-client');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');

const router = express.Router();
const WHAT = 'events';

/* ─── Discord scheduled events sync ─────────────────────── */
/* Fetches guild scheduled events from Discord and merges them into the
   events list. Completed events stay, with status 'complete'. */
let eventsSyncAt = 0;

function mapDiscordEventStatus(discordStatus) {
  /* Discord statuses: 1=SCHEDULED, 2=ACTIVE, 3=COMPLETED, 4=CANCELED */
  switch (discordStatus) {
    case 1: return 'planned';
    case 2: return 'active';
    case 3: return 'complete';
    case 4: return 'cancelled';
    default: return 'planned';
  }
}

const fromDiscord = (de) => ({
  discordEventId: 'discord-' + de.id,
  name: de.name ?? null,
  status: mapDiscordEventStatus(de.status),
  date: de.scheduled_start_time || null,
  map: (de.entity_metadata && de.entity_metadata.location) || null,
  description: de.description || null,
});

async function syncDiscordScheduledEvents() {
  if (!discordClient.DISCORD_BOT_TOKEN || !discordClient.DISCORD_GUILD_ID) return;
  try {
    const discordEvents = await discordClient.discordRequest(
      '/guilds/' + discordClient.DISCORD_GUILD_ID + '/scheduled-events'
    );
    if (!Array.isArray(discordEvents)) return;
    const sent = await events.sync(discordEvents.map(fromDiscord));
    if (!sent.ok) throw new Error(sent.error);
    eventsSyncAt = Date.now();
    log.debug('[events-sync] Sync complete: ' + sent.result.created + ' new, ' + sent.result.updated + ' changed of ' + discordEvents.length);
  } catch (err) {
    log.error('[events-sync] Discord sync failed:', err.message);
  }
}

router.get('/events', route(async (_req, res) => {
  /* Auto-sync from Discord scheduled events (cached) */
  if (Date.now() - eventsSyncAt > store.EVENTS_SYNC_TTL) {
    await syncDiscordScheduledEvents();
  }
  const list = take(res, await events.list(), WHAT);
  if (list !== undefined) res.json(list);
}));

router.post('/events', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, route(async (req, res) => {
  const { name, type, status, date, map, airframes, description, slots } = req.body;
  if (!name || !type || !date) {
    return res.status(400).json({ error: 'name, type and date are required' });
  }
  const sent = await events.create({
    name: String(name).trim(),
    type,
    status: status || 'planned',
    date,
    map: map || '',
    airframes: Array.isArray(airframes) ? airframes : [String(airframes || 'Any')],
    description: String(description || '').trim(),
    slots: Number(slots) || 0,
    filledSlots: 0,
  });
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.status(201).json(sent.result);
}));

router.put('/events/:id', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, route(async (req, res) => {
  const sent = await events.update(Number(req.params.id), req.body);
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.json(sent.result);
}));

router.delete('/events/:id', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, route(async (req, res) => {
  const sent = await events.remove(Number(req.params.id));
  if (!sent.ok) return refuse(res, sent, WHAT);
  res.json({ ok: true });
}));

/* Admin: force-refresh Discord scheduled events sync */
router.post('/events/sync', writeOpsLimiter, auth.requireAuth, auth.requireAdmin, route(async (_req, res) => {
  eventsSyncAt = 0;
  await syncDiscordScheduledEvents();
  const list = take(res, await events.list(), WHAT);
  if (list !== undefined) res.json({ ok: true, message: 'Discord events synced.', count: list.length });
}));

module.exports = router;
