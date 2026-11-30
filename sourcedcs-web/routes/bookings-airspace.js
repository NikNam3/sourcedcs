'use strict';
/* Airspace bookings: they live in the SOT, item bookings/airspace
   (docs/wip/DES-SSOT-P04.md section 5.2), with ids written A<n> here. The SOT
   keeps the 999 ft conflict rule; this file keeps the checks that need crc-sync's
   registry (the airspace exists, the altitude is in its band) and our users. */
const log = require('../logger');

const auth = require('../auth');
const crcsync = require('../crcsync-client');
const ab = require('../airspace-bookings');
const notices = require('../booking-notices');
const { getSot } = require('../sot');
const { toWebId } = require('../booking-ids');

const DOMAIN = 'bookings';
const ITEM = 'airspace';
const UNAVAILABLE = { error: 'bookings unavailable' };
const REGISTRY_DOWN = 'crc-sync unreachable: airspace limits cannot be checked right now';
const TIMES_INVALID = { error: 'startTime/endTime must be valid, with endTime after startTime' };

const actorOf = (req) => ({ sub: req.user.sub, name: req.user.name || req.user.sub });

/* A SOT record in the web's field names (design section 5.1). */
function toWebBooking(rec) {
  return {
    id: toWebId(rec.id), resourceType: 'airspace', airspaceRef: rec.airspaceRef, altitude: rec.altitudeFt,
    startTime: rec.startUtc, endTime: rec.endUtc, bookedBy: rec.bookedBy, createdAt: rec.createdAt,
  };
}

/* The SOT's list: {records, state: 'OK' | 'OLD', asOf}, or {state: 'UNAVAILABLE'}
   when it has none to give (NONE, or no SOT). */
async function read() {
  const sot = getSot();
  if (!sot) return { state: 'UNAVAILABLE', asOf: null };
  const answer = await sot.get(DOMAIN, ITEM);
  if (answer.state !== 'OK' || !Array.isArray(answer.value)) {
    if (answer.state !== 'OK') log.warn('[bookings] SOT has no airspace bookings to give: ' + answer.reason);
    return { state: 'UNAVAILABLE', asOf: null };
  }
  return { records: answer.value, state: answer.old ? 'OLD' : 'OK', asOf: answer.asOf };
}

/* For the list: {bookings, airspace: {state, asOf}}. */
async function list() {
  const r = await read();
  return { bookings: (r.records || []).map(toWebBooking), airspace: { state: r.state, asOf: r.asOf } };
}

/* A send's refusal as our answer: the statuses in `pass` go through with the
   SOT's error (a 400's field message when it gave one), anything else
   (unreachable included) is 503. */
function refuse(res, result, pass) {
  if (pass.includes(result.status)) return res.status(result.status).json({ error: result.detail ?? result.error });
  log.warn('[bookings] SOT send failed: ' + result.status + ' ' + result.error);
  return res.status(503).json(UNAVAILABLE);
}

/* Looks up one airspace definition through the 30 s read cache; { err: {status, error} } when it cannot. */
async function lookupAirspace(ref) {
  const r = await crcsync.getClient().listAirspaces(ref.theater);
  if (!r.ok) return { err: { status: 503, error: REGISTRY_DOWN } };
  const entry = r.airspaces.find(a => a.definition && a.definition.airspaceId === ref.airspaceId);
  if (!entry) return { err: { status: 404, error: 'Airspace not found in the ' + ref.theater + ' registry' } };
  return { def: entry.definition };
}

/* A number or a numeric string; null, '', booleans and arrays would otherwise coerce to 0 or 1. */
function altitudeInput(v) {
  return typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN;
}

function checkAirspaceAltitude(def, altitude) {
  if (!ab.isValidAltitude(altitude)) {
    return 'altitude must be a whole number of feet between ' + ab.MIN_ALTITUDE_FT + ' and ' + ab.MAX_ALTITUDE_FT;
  }
  if (!ab.altitudeInBand(altitude, def)) {
    return 'altitude must be within the airspace limits (' + ab.bandText(def) + ')';
  }
  return null;
}

const resourceOf = (def) => ({ name: def.name, frequency: def.workingFrequencyMhz != null ? String(def.workingFrequencyMhz) : '' });

/* The record for an A id, checked for the owner or a booking admin; answers
   and returns null when it cannot. A list that is old is not good enough to
   judge a change on. */
async function ownRecord(req, res, id, verb) {
  const r = await read();
  if (r.state !== 'OK') { res.status(503).json(UNAVAILABLE); return null; }
  const rec = r.records.find(x => x.id === id);
  if (!rec) { res.status(404).json({ error: 'Booking not found' }); return null; }
  const isOwner = rec.bookedBy && rec.bookedBy.sub === req.user.sub;
  if (!isOwner && !auth.isBookingAdminUser(req)) {
    res.status(403).json({ error: 'You can only ' + verb + ' your own bookings' });
    return null;
  }
  return rec;
}

/* POST /api/bookings for resourceType 'airspace' */
async function create(req, res, bookedBy) {
  const b = req.body || {};
  const r = b.airspaceRef || {};
  if (typeof r.theater !== 'string' || typeof r.airspaceId !== 'string' || !r.theater || !r.airspaceId || r.theater.length > 64 || r.airspaceId.length > 64) {
    return res.status(400).json({ error: 'airspaceRef { theater, airspaceId } is required' });
  }
  const start = new Date(b.startTime);
  const end = new Date(b.endTime);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return res.status(400).json(TIMES_INVALID);
  const sot = getSot();
  if (!sot) return res.status(503).json(UNAVAILABLE);

  const airspaceRef = { theater: r.theater, airspaceId: r.airspaceId };
  const found = await lookupAirspace(airspaceRef);
  if (found.err) return res.status(found.err.status).json({ error: found.err.error });
  const altitudeFt = altitudeInput(b.altitude);
  const altErr = checkAirspaceAltitude(found.def, altitudeFt);
  if (altErr) return res.status(400).json({ error: altErr });

  /* The SOT assigns id and createdAt. */
  const booking = { airspaceRef, altitudeFt, startUtc: start.toISOString(), endUtc: end.toISOString(), bookedBy };
  const sent = await sot.send(DOMAIN, ITEM, { op: 'book', booking }, actorOf(req));
  if (!sent.ok) return refuse(res, sent, [400, 409]);

  const id = sent.result && sent.result.id;
  const after = await read();
  const rec = after.records && after.records.find(x => x.id === id);
  /* Booked, but the re-read does not show it yet: the id only, and no notice. */
  if (!rec) return res.status(201).json({ id: toWebId(id) });
  const web = toWebBooking(rec);
  log.debug('[bookings] Booking ' + web.id + ' created by ' + bookedBy.name);
  res.status(201).json(web);
  notices.notifyBooked(web, resourceOf(found.def));
}

/* PUT /api/bookings/A<n> */
async function update(req, res, id) {
  if (!getSot()) return res.status(503).json(UNAVAILABLE);
  const rec = await ownRecord(req, res, id, 'edit');
  if (!rec) return;

  const b = req.body || {};
  const start = new Date(b.startTime !== undefined ? b.startTime : rec.startUtc);
  const end = new Date(b.endTime !== undefined ? b.endTime : rec.endUtc);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return res.status(400).json(TIMES_INVALID);
  const found = await lookupAirspace(rec.airspaceRef);
  if (found.err) return res.status(found.err.status).json({ error: found.err.error });
  const altitudeFt = b.altitude !== undefined ? altitudeInput(b.altitude) : rec.altitudeFt;
  const altErr = checkAirspaceAltitude(found.def, altitudeFt);
  if (altErr) return res.status(400).json({ error: altErr });

  const move = { op: 'move', id, startUtc: start.toISOString(), endUtc: end.toISOString(), altitudeFt };
  const sent = await getSot().send(DOMAIN, ITEM, move, actorOf(req));
  if (!sent.ok) return refuse(res, sent, [400, 404, 409]);
  res.json(toWebBooking({ ...rec, startUtc: move.startUtc, endUtc: move.endUtc, altitudeFt }));
}

/* DELETE /api/bookings/A<n>; needs no registry, so it works while crc-sync is down. */
async function cancel(req, res, id) {
  if (!getSot()) return res.status(503).json(UNAVAILABLE);
  const rec = await ownRecord(req, res, id, 'cancel');
  if (!rec) return;
  const sent = await getSot().send(DOMAIN, ITEM, { op: 'cancel', id }, actorOf(req));
  if (!sent.ok) return refuse(res, sent, [404]);
  log.debug('[bookings] Booking ' + toWebId(id) + ' cancelled by ' + (req.user.name || req.user.sub));
  res.json({ ok: true });
  notices.notifyCancelled(toWebBooking(rec), null);
}

module.exports = { toWebBooking, list, create, update, cancel };
