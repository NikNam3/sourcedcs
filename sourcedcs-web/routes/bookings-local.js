'use strict';
/* Controller position and legacy range bookings: they live in bookings.json
   with plain number ids. routes/bookings.js routes the /bookings calls here;
   this file also owns the /booking-resources routes. The `airspace` entries
   an older bookings.json may hold are ignored (docs/wip/DES-SSOT-P04.md 5.5). */
const log = require('../logger');

const express = require('express');
const store = require('../store');
const auth = require('../auth');
const { writeOpsLimiter } = require('../rate-limiters');
const ab = require('../airspace-bookings');
const notices = require('../booking-notices');

const router = express.Router();

const LEGACY_REFUSAL = 'legacy ranges are read-only history: book a registry airspace';
const TIMES_INVALID = { error: 'startTime/endTime must be valid, with endTime after startTime' };

const isLocal = (b) => b.resourceType === 'controller' || b.resourceType === 'range';

/* Controller positions: exclusive per overlapping time window (any other
   booking on the same position with an overlapping window is a conflict) */
function findControllerConflict(resourceId, start, end, excludeBookingId) {
  return store.state.bookings.find(b =>
    b.resourceType === 'controller' &&
    b.resourceId === resourceId &&
    b.id !== excludeBookingId &&
    ab.overlap(start, end, new Date(b.startTime), new Date(b.endTime))
  );
}

/* Ranges: multiple overlapping-window bookings are allowed as long as their
   deconfliction altitudes are at least 999ft apart */
function findRangeConflict(resourceId, start, end, altitude, excludeBookingId) {
  return store.state.bookings.find(b =>
    b.resourceType === 'range' &&
    b.resourceId === resourceId &&
    b.id !== excludeBookingId &&
    ab.overlap(start, end, new Date(b.startTime), new Date(b.endTime)) &&
    Math.abs(altitude - b.altitude) < ab.SEPARATION_FT
  );
}

function findBookingResource(resourceType, resourceId) {
  const list = resourceType === 'range' ? store.state.bookingResources.ranges : store.state.bookingResources.controllers;
  return list.find(r => r.id === resourceId);
}

function findBooking(id) {
  return store.state.bookings.findIndex(bk => bk.id === id && isLocal(bk));
}

/* GET /api/booking-resources — members-only read; notifyChannelId only
   included for booking admins (mirrors /flight-plans/config) */
router.get('/booking-resources', auth.requireAuth, (req, res) => {
  const out = { ranges: store.state.bookingResources.ranges, controllers: store.state.bookingResources.controllers };
  if (auth.isBookingAdminUser(req)) out.notifyChannelId = store.state.bookingResources.notifyChannelId || '';
  res.json(out);
});

router.put('/booking-resources/config', writeOpsLimiter, auth.requireAuth, auth.requireBookingAdmin, (req, res) => {
  const ch = store.sanitizeStr((req.body || {}).notifyChannelId, 32).replace(/\D/g, '');
  store.state.bookingResources.notifyChannelId = ch;
  store.saveJSON(store.BOOKING_RESOURCES_FILE, store.state.bookingResources);
  res.json({ notifyChannelId: store.state.bookingResources.notifyChannelId });
});

/* ── Legacy ranges ──
   Ranges are legacy since the airspace registry (docs/adr/0098), and their
   bookings are read-only history (the migration is retired,
   docs/wip/DES-SSOT-P04.md 5.5): no new range is created, and once the last
   one is deleted the update/delete routes answer 410 too. */
const GONE = { error: 'Legacy ranges are retired: book registry airspaces instead' };
function legacyGone(req, res, next) {
  if (!store.state.bookingResources.ranges.length) return res.status(410).json(GONE);
  next();
}

router.post('/booking-resources/ranges', writeOpsLimiter, auth.requireAuth, auth.requireBookingAdmin, (_req, res) => {
  res.status(410).json(GONE);
});

router.put('/booking-resources/ranges/:id', writeOpsLimiter, auth.requireAuth, auth.requireBookingAdmin, legacyGone, (req, res) => {
  const idx = store.state.bookingResources.ranges.findIndex(r => r.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Range not found' });
  const { name, frequency, minAltitude, maxAltitude } = req.body || {};
  const range = store.state.bookingResources.ranges[idx];
  if (name !== undefined) range.name = store.sanitizeStr(name, 64);
  if (frequency !== undefined) range.frequency = store.sanitizeStr(frequency, 16);
  if (minAltitude !== undefined || maxAltitude !== undefined) {
    const min = minAltitude !== undefined ? Number(minAltitude) : range.minAltitude;
    const max = maxAltitude !== undefined ? Number(maxAltitude) : range.maxAltitude;
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
      return res.status(400).json({ error: 'minAltitude must be a number less than maxAltitude' });
    }
    range.minAltitude = min;
    range.maxAltitude = max;
  }
  store.saveJSON(store.BOOKING_RESOURCES_FILE, store.state.bookingResources);
  res.json(range);
});

router.delete('/booking-resources/ranges/:id', writeOpsLimiter, auth.requireAuth, auth.requireBookingAdmin, legacyGone, (req, res) => {
  const idx = store.state.bookingResources.ranges.findIndex(r => r.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Range not found' });
  const id = req.params.id;
  store.state.bookingResources.ranges.splice(idx, 1);
  store.state.bookings = store.state.bookings.filter(b => !(b.resourceType === 'range' && b.resourceId === id));
  store.saveJSON(store.BOOKING_RESOURCES_FILE, store.state.bookingResources);
  store.saveJSON(store.BOOKINGS_FILE, store.state.bookings);
  log.debug('[bookings] Range ' + id + ' deleted (cascaded any bookings) by ' + (req.user.name || req.user.sub));
  res.json({ ok: true });
});

/* ── Controller positions CRUD ── */
router.post('/booking-resources/controllers', writeOpsLimiter, auth.requireAuth, auth.requireBookingAdmin, (req, res) => {
  const { id, name, frequency } = req.body || {};
  if (!id || !name || !frequency) return res.status(400).json({ error: 'id, name and frequency are required' });
  const cleanId = store.sanitizeStr(id, 32);
  if (store.state.bookingResources.controllers.find(c => c.id === cleanId)) return res.status(409).json({ error: 'Controller position ID already exists' });
  const ctrl = { id: cleanId, name: store.sanitizeStr(name, 64), frequency: store.sanitizeStr(frequency, 16) };
  store.state.bookingResources.controllers.push(ctrl);
  store.saveJSON(store.BOOKING_RESOURCES_FILE, store.state.bookingResources);
  res.status(201).json(ctrl);
});

router.put('/booking-resources/controllers/:id', writeOpsLimiter, auth.requireAuth, auth.requireBookingAdmin, (req, res) => {
  const idx = store.state.bookingResources.controllers.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Controller position not found' });
  const { name, frequency } = req.body || {};
  const ctrl = store.state.bookingResources.controllers[idx];
  if (name !== undefined) ctrl.name = store.sanitizeStr(name, 64);
  if (frequency !== undefined) ctrl.frequency = store.sanitizeStr(frequency, 16);
  store.saveJSON(store.BOOKING_RESOURCES_FILE, store.state.bookingResources);
  res.json(ctrl);
});

router.delete('/booking-resources/controllers/:id', writeOpsLimiter, auth.requireAuth, auth.requireBookingAdmin, (req, res) => {
  const idx = store.state.bookingResources.controllers.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Controller position not found' });
  const id = req.params.id;
  store.state.bookingResources.controllers.splice(idx, 1);
  store.state.bookings = store.state.bookings.filter(b => !(b.resourceType === 'controller' && b.resourceId === id));
  store.saveJSON(store.BOOKING_RESOURCES_FILE, store.state.bookingResources);
  store.saveJSON(store.BOOKINGS_FILE, store.state.bookings);
  log.debug('[bookings] Controller position ' + id + ' deleted (cascaded any bookings) by ' + (req.user.name || req.user.sub));
  res.json({ ok: true });
});

/* ── Bookings, called from routes/bookings.js ── */
function list() {
  return store.state.bookings.filter(isLocal);
}

/* POST /api/bookings for resourceType 'controller' or 'range' */
function create(req, res, bookedBy) {
  const b = req.body || {};
  if (b.resourceType === 'range') return res.status(409).json({ error: LEGACY_REFUSAL });
  const start = new Date(b.startTime);
  const end = new Date(b.endTime);
  const resourceId = store.sanitizeStr(b.resourceId, 32);
  const resource = findBookingResource('controller', resourceId);
  if (!resource) return res.status(404).json({ error: 'Resource not found' });
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return res.status(400).json(TIMES_INVALID);
  if (findControllerConflict(resourceId, start, end, null)) {
    return res.status(409).json({ error: 'Controller position already booked for an overlapping time window' });
  }

  const booking = {
    id: store.state.nextBookingId++,
    resourceType: 'controller',
    bookedBy,
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    createdAt: new Date().toISOString(),
    resourceId,
  };
  store.state.bookings.push(booking);
  store.saveJSON(store.BOOKINGS_FILE, store.state.bookings);
  log.debug('[bookings] Booking ' + booking.id + ' created by ' + booking.bookedBy.name);
  res.status(201).json(booking);
  notices.notifyBooked(booking, resource);
}

/* PUT /api/bookings/:id for a plain number id */
function update(req, res, id) {
  const idx = findBooking(id);
  if (idx === -1) return res.status(404).json({ error: 'Booking not found' });
  const booking = store.state.bookings[idx];
  const isOwner = booking.bookedBy && booking.bookedBy.sub === req.user.sub;
  if (!isOwner && !auth.isBookingAdminUser(req)) {
    return res.status(403).json({ error: 'You can only edit your own bookings' });
  }

  const b = req.body || {};
  const start = b.startTime !== undefined ? new Date(b.startTime) : new Date(booking.startTime);
  const end = b.endTime !== undefined ? new Date(b.endTime) : new Date(booking.endTime);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return res.status(400).json(TIMES_INVALID);

  const resource = findBookingResource(booking.resourceType, booking.resourceId);
  if (!resource) return res.status(404).json({ error: 'Resource no longer exists' });
  let altitude = booking.altitude;
  if (booking.resourceType === 'range') {
    if (b.altitude !== undefined) altitude = Number(b.altitude);
    if (!Number.isFinite(altitude) || altitude < resource.minAltitude || altitude > resource.maxAltitude) {
      return res.status(400).json({ error: 'altitude must be between ' + resource.minAltitude + ' and ' + resource.maxAltitude });
    }
    const conflict = findRangeConflict(booking.resourceId, start, end, altitude, booking.id);
    if (conflict) {
      return res.status(409).json({ error: 'Range already booked at ' + conflict.altitude + 'ft in an overlapping time window — choose an altitude at least ' + ab.SEPARATION_FT + 'ft away' });
    }
  } else if (findControllerConflict(booking.resourceId, start, end, booking.id)) {
    return res.status(409).json({ error: 'Controller position already booked for an overlapping time window' });
  }

  booking.startTime = start.toISOString();
  booking.endTime = end.toISOString();
  if (booking.resourceType === 'range') booking.altitude = altitude;
  store.saveJSON(store.BOOKINGS_FILE, store.state.bookings);
  res.json(booking);
}

/* DELETE /api/bookings/:id for a plain number id */
function cancel(req, res, id) {
  const idx = findBooking(id);
  if (idx === -1) return res.status(404).json({ error: 'Booking not found' });
  const booking = store.state.bookings[idx];
  const isOwner = booking.bookedBy && booking.bookedBy.sub === req.user.sub;
  if (!isOwner && !auth.isBookingAdminUser(req)) {
    return res.status(403).json({ error: 'You can only cancel your own bookings' });
  }
  const resource = findBookingResource(booking.resourceType, booking.resourceId);
  store.state.bookings.splice(idx, 1);
  store.saveJSON(store.BOOKINGS_FILE, store.state.bookings);
  log.debug('[bookings] Booking ' + id + ' cancelled by ' + (req.user.name || req.user.sub));
  res.json({ ok: true });
  notices.notifyCancelled(booking, resource);
}

module.exports = { router, list, create, update, cancel };
