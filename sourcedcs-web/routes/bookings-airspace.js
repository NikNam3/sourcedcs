'use strict';
/* Airspace bookings: a block of an area for a time, in the SOT (item
   bookings/airspace, docs/adr/0182), with ids written A<n> here. The SOT holds
   every rule about the area and the other bookings; this file knows our users:
   the owner or a booking admin changes one. */
const log = require('../logger');

const auth = require('../auth');
const airspaces = require('../records/airspaces');
const notices = require('../booking-notices');
const { refuse } = require('../http-answers');
const { getSot } = require('../sot');
const { toWebId } = require('../booking-ids');

const DOMAIN = 'bookings';
const ITEM = 'airspace';
const UNAVAILABLE = { error: 'bookings unavailable' };

/* Our field name to the SOT's, for what a booking's owner may set. */
const FIELDS = { startTime: 'startUtc', endTime: 'endUtc', floor: 'floor', ceiling: 'ceiling', callsigns: 'callsigns' };

const actorOf = (req) => ({ sub: req.user.sub, name: req.user.name || req.user.sub });

/* The fields the body gives, under the SOT's names. */
function fieldsIn(body) {
  return Object.fromEntries(Object.entries(FIELDS).filter(([ours]) => body[ours] !== undefined).map(([ours, theirs]) => [theirs, body[ours]]));
}

/* A SOT record in the web's field names. */
function toWebBooking(rec) {
  return {
    id: toWebId(rec.id), resourceType: 'airspace', airspaceRef: rec.airspaceRef, floor: rec.floor, ceiling: rec.ceiling,
    callsigns: rec.callsigns, startTime: rec.startUtc, endTime: rec.endUtc, bookedBy: rec.bookedBy, createdAt: rec.createdAt,
  };
}

/* The SOT's list: {records, state: 'OK' | 'OLD', asOf}, or {records: [], state:
   'UNAVAILABLE'} when it has none to give (NONE, or no SOT). */
async function read() {
  const sot = getSot();
  const answer = sot ? await sot.get(DOMAIN, ITEM) : { state: 'NONE', reason: 'NOT_CONFIGURED' };
  if (answer.state !== 'OK') {
    log.warn('[bookings] SOT has no airspace bookings to give: ' + answer.reason);
    return { records: [], state: 'UNAVAILABLE', asOf: null };
  }
  return { records: answer.value, state: answer.old ? 'OLD' : 'OK', asOf: answer.asOf };
}

/* For the list: {bookings, airspace: {state, asOf}}. */
async function list() {
  const { records, state, asOf } = await read();
  return { bookings: records.map(toWebBooking), airspace: { state, asOf } };
}

async function find(id) {
  return (await read()).records.find(rec => rec.id === id);
}

/* The booked area's definition, for a notice; null when it is not known. */
async function areaOf(ref) {
  const { value } = await airspaces.list();
  const row = value && value.airspaces.find(a => a.key === airspaces.keyOf(ref));
  return row ? row.record : null;
}

/* The record for an A id, checked for the owner or a booking admin; answers
   and returns null when it cannot. A list that is old is not good enough to
   judge a change on. */
async function ownRecord(req, res, id, verb) {
  const { records, state } = await read();
  if (state !== 'OK') { res.status(503).json(UNAVAILABLE); return null; }
  const rec = records.find(x => x.id === id);
  if (!rec) { res.status(404).json({ error: 'Booking not found' }); return null; }
  const isOwner = rec.bookedBy && rec.bookedBy.sub === req.user.sub;
  if (!isOwner && !auth.isBookingAdminUser(req)) {
    res.status(403).json({ error: 'You can only ' + verb + ' your own bookings' });
    return null;
  }
  return rec;
}

/* POST /api/bookings for resourceType 'airspace'. The SOT assigns id and createdAt. */
async function create(req, res, bookedBy) {
  const sot = getSot();
  if (!sot) return res.status(503).json(UNAVAILABLE);
  const body = req.body || {};
  const booking = { airspaceRef: body.airspaceRef, ...fieldsIn(body), bookedBy };
  const sent = await sot.send(DOMAIN, ITEM, { op: 'book', booking }, actorOf(req));
  if (!sent.ok) return refuse(res, sent, 'bookings');

  const rec = await find(sent.result.id);
  /* Booked, but the re-read does not show it: the id only, and no notice. */
  if (!rec) return res.status(201).json({ id: toWebId(sent.result.id) });
  const web = toWebBooking(rec);
  log.debug('[bookings] Booking ' + web.id + ' created by ' + bookedBy.name);
  res.status(201).json(web);
  notices.notifyAirspaceBooked(web, await areaOf(rec.airspaceRef));
}

/* PUT /api/bookings/A<n> */
async function update(req, res, id) {
  const rec = await ownRecord(req, res, id, 'edit');
  if (!rec) return;
  const fields = fieldsIn(req.body || {});
  const sent = await getSot().send(DOMAIN, ITEM, { op: 'change', id, ...fields }, actorOf(req));
  if (!sent.ok) return refuse(res, sent, 'bookings');
  res.json(toWebBooking(await find(id) || { ...rec, ...fields }));
}

/* DELETE /api/bookings/A<n> */
async function cancel(req, res, id) {
  const rec = await ownRecord(req, res, id, 'cancel');
  if (!rec) return;
  const sent = await getSot().send(DOMAIN, ITEM, { op: 'cancel', id }, actorOf(req));
  if (!sent.ok) return refuse(res, sent, 'bookings');
  log.debug('[bookings] Booking ' + toWebId(id) + ' cancelled by ' + (req.user.name || req.user.sub));
  res.json({ ok: true });
  notices.notifyCancelled(toWebBooking(rec), null);
}

module.exports = { list, create, update, cancel };
