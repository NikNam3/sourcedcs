'use strict';
/* Controller position and legacy range bookings, with plain number ids
   (records/controller-bookings.js). routes/bookings.js routes the /bookings
   calls here; this file also owns the /booking-resources routes. */
const log = require('../logger');

const express = require('express');
const store = require('../store');
const auth = require('../auth');
const bookingResources = require('../records/booking-resources');
const controllerBookings = require('../records/controller-bookings');
const bookingRules = require('../records/booking-rules');
const { route, take, refuse } = require('../http-answers');
const { writeOpsLimiter } = require('../rate-limiters');
const notices = require('../booking-notices');

const router = express.Router();
const RESOURCES = 'booking resources';
const BOOKINGS = 'bookings';
const admin = [writeOpsLimiter, auth.requireAuth, auth.requireBookingAdmin];

const LEGACY_REFUSAL = 'legacy ranges are read-only history: book a registry airspace';

const given = (value, clean) => (value === undefined ? undefined : clean(value));
const nameIn = (value) => given(value, v => store.sanitizeStr(v, 64));
const frequencyIn = (value) => given(value, v => store.sanitizeStr(v, 16));

/* GET /api/booking-resources — members-only read; notifyChannelId only
   included for booking admins (mirrors /flight-plans/config) */
router.get('/booking-resources', auth.requireAuth, route(async (req, res) => {
  const resources = take(res, await bookingResources.get(), RESOURCES);
  if (resources === undefined) return;
  const out = { ranges: resources.ranges, controllers: resources.controllers };
  if (auth.isBookingAdminUser(req)) out.notifyChannelId = resources.notifyChannelId;
  res.json(out);
}));

router.put('/booking-resources/config', admin, route(async (req, res) => {
  const sent = await bookingResources.setChannel(store.sanitizeStr((req.body || {}).notifyChannelId, 32).replace(/\D/g, ''));
  if (!sent.ok) return refuse(res, sent, RESOURCES);
  res.json(sent.result);
}));

/* ── Legacy ranges ──
   Ranges are legacy since the airspace registry (docs/adr/0098), and their
   bookings are read-only history (the migration is retired,
   docs/wip/DES-SSOT-P04.md 5.5): no new range is created, and once the last
   one is deleted the update/delete routes answer 410 too. */
const GONE = { error: 'Legacy ranges are retired: book registry airspaces instead' };
const legacyGone = route(async (_req, res, next) => {
  const resources = take(res, await bookingResources.get(), RESOURCES);
  if (resources === undefined) return;
  if (!resources.ranges.length) return res.status(410).json(GONE);
  next();
});

router.post('/booking-resources/ranges', admin, (_req, res) => {
  res.status(410).json(GONE);
});

router.put('/booking-resources/ranges/:id', admin, legacyGone, route(async (req, res) => {
  const { name, frequency, minAltitude, maxAltitude } = req.body || {};
  const sent = await bookingResources.updateRange(req.params.id, {
    name: nameIn(name), frequency: frequencyIn(frequency), minAltitude: given(minAltitude, Number), maxAltitude: given(maxAltitude, Number),
  });
  if (!sent.ok) return refuse(res, sent, RESOURCES);
  res.json(sent.result);
}));

router.delete('/booking-resources/ranges/:id', admin, legacyGone, route(async (req, res) => {
  const { id } = req.params;
  const sent = await bookingRules.removeRange(id);
  if (!sent.ok) return refuse(res, sent, RESOURCES);
  log.debug('[bookings] Range ' + id + ' deleted with its bookings by ' + (req.user.name || req.user.sub));
  res.json({ ok: true });
}));

/* ── Controller positions CRUD ── */
router.post('/booking-resources/controllers', admin, route(async (req, res) => {
  const { id, name, frequency } = req.body || {};
  if (!id || !name || !frequency) return res.status(400).json({ error: 'id, name and frequency are required' });
  const sent = await bookingResources.createController({ id: store.sanitizeStr(id, 32), name: nameIn(name), frequency: frequencyIn(frequency) });
  if (!sent.ok) return refuse(res, sent, RESOURCES);
  res.status(201).json(sent.result);
}));

router.put('/booking-resources/controllers/:id', admin, route(async (req, res) => {
  const { name, frequency } = req.body || {};
  const sent = await bookingResources.updateController(req.params.id, { name: nameIn(name), frequency: frequencyIn(frequency) });
  if (!sent.ok) return refuse(res, sent, RESOURCES);
  res.json(sent.result);
}));

router.delete('/booking-resources/controllers/:id', admin, route(async (req, res) => {
  const { id } = req.params;
  const sent = await bookingRules.removeController(id);
  if (!sent.ok) return refuse(res, sent, RESOURCES);
  log.debug('[bookings] Controller position ' + id + ' deleted with its bookings by ' + (req.user.name || req.user.sub));
  res.json({ ok: true });
}));

/* ── Bookings, called from routes/bookings.js ── */

const list = () => controllerBookings.list();

/* The position or range a booking is for, for its Discord notice. */
async function resourceOf(booking) {
  const { value: resources } = await bookingResources.get();
  return resources && bookingResources.resourceIn(resources, booking.resourceType, booking.resourceId);
}

/* POST /api/bookings for resourceType 'controller' or 'range' */
async function create(req, res, bookedBy) {
  const b = req.body || {};
  if (b.resourceType === 'range') return res.status(409).json({ error: LEGACY_REFUSAL });
  const sent = await controllerBookings.create({
    resourceId: store.sanitizeStr(b.resourceId, 32), startTime: b.startTime, endTime: b.endTime, bookedBy,
  });
  if (!sent.ok) return refuse(res, sent, BOOKINGS);
  const booking = sent.result;
  log.debug('[bookings] Booking ' + booking.id + ' created by ' + booking.bookedBy.name);
  res.status(201).json(booking);
  notices.notifyBooked(booking, await resourceOf(booking));
}

/* The booking, when this user may change it; otherwise it answers and gives undefined. */
async function ownBooking(req, res, id, refusal) {
  const booking = take(res, await controllerBookings.get(id), BOOKINGS, { fresh: true });
  if (booking === undefined) return undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found' });
    return undefined;
  }
  const isOwner = booking.bookedBy && booking.bookedBy.sub === req.user.sub;
  if (!isOwner && !auth.isBookingAdminUser(req)) {
    res.status(403).json({ error: refusal });
    return undefined;
  }
  return booking;
}

/* PUT /api/bookings/:id for a plain number id */
async function update(req, res, id) {
  if (!(await ownBooking(req, res, id, 'You can only edit your own bookings'))) return;
  const { startTime, endTime, altitude } = req.body || {};
  const sent = await controllerBookings.update(id, { startTime, endTime, altitude });
  if (!sent.ok) return refuse(res, sent, BOOKINGS);
  res.json(sent.result);
}

/* DELETE /api/bookings/:id for a plain number id */
async function cancel(req, res, id) {
  const booking = await ownBooking(req, res, id, 'You can only cancel your own bookings');
  if (!booking) return;
  const sent = await controllerBookings.remove(id);
  if (!sent.ok) return refuse(res, sent, BOOKINGS);
  log.debug('[bookings] Booking ' + id + ' cancelled by ' + (req.user.name || req.user.sub));
  res.json({ ok: true });
  notices.notifyCancelled(booking, await resourceOf(booking));
}

module.exports = { router, list, create, update, cancel };
