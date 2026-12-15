'use strict';
/* The /bookings routes. A booking has one of two homes
   (docs/wip/DES-SSOT-P04.md section 5.2): an airspace booking lives in the SOT
   (routes/bookings-airspace.js, ids A<n>), a controller or legacy range booking
   in records/controller-bookings.js (routes/bookings-local.js, plain number ids). This file
   routes each call to its home and merges the two lists. */
const express = require('express');
const auth = require('../auth');
const accounts = require('../records/accounts');
const members = require('../records/members');
const { findRosterEntry } = require('../member-facts');
const { route, take } = require('../http-answers');
const { writeOpsLimiter, bookingLimiter } = require('../rate-limiters');
const { parseWebId } = require('../booking-ids');
const local = require('./bookings-local');
const airspace = require('./bookings-airspace');

const router = express.Router();
const NOT_FOUND = { error: 'Booking not found' };

/* Resolves the display name to attribute a booking to: roster callsign if
   the pilot is linked, else the registered pilot's callsign, else the raw
   Casdoor name. Without an answer it is the name in the token. */
async function bookingDisplayName(req) {
  const { value: pilot } = await accounts.get(req.user.sub);
  const { value: list } = await members.list();
  const entry = pilot ? findRosterEntry(pilot, list || []) : null;
  return (entry && entry.callsign) || (pilot && pilot.callsign) || req.user.name || req.user.sub;
}

router.use(local.router);

/* GET /api/bookings: {bookings, airspace: {state: 'OK' | 'OLD' | 'UNAVAILABLE', asOf}}.
   The local bookings are listed whatever the SOT answers. */
router.get('/bookings', auth.requireAuth, route(async (_req, res) => {
  const own = take(res, await local.list(), 'bookings');
  if (own === undefined) return;
  const sot = await airspace.list();
  const bookings = [...own, ...sot.bookings]
    .sort((a, b) => new Date(a.startTime) - new Date(b.startTime));
  res.json({ bookings, airspace: sot.airspace });
}));

router.post('/bookings', bookingLimiter, auth.requireAuth, route(async (req, res) => {
  const type = (req.body || {}).resourceType;
  if (!['range', 'controller', 'airspace'].includes(type)) {
    return res.status(400).json({ error: 'resourceType must be "airspace" or "controller"' });
  }
  const bookedBy = { sub: req.user.sub, name: await bookingDisplayName(req) };
  if (type === 'airspace') return airspace.create(req, res, bookedBy);
  return local.create(req, res, bookedBy);
}));

/* PUT and DELETE route on the id's home; an id that names neither is 404. */
function byHome(handler) {
  return route((req, res) => {
    const ref = parseWebId(req.params.id);
    if (!ref) return res.status(404).json(NOT_FOUND);
    return (ref.home === 'sot' ? airspace : local)[handler](req, res, ref.id);
  });
}

router.put('/bookings/:id', writeOpsLimiter, auth.requireAuth, byHome('update'));
router.delete('/bookings/:id', writeOpsLimiter, auth.requireAuth, byHome('cancel'));

module.exports = router;
