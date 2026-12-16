'use strict';
/* Bookings of a controller position, and the last ones of the legacy ranges:
   {id, resourceType, resourceId, startTime, endTime, bookedBy: {sub, name},
   createdAt, altitude?}. The file may hold `airspace` entries of an older
   version (docs/wip/DES-SSOT-P04.md 5.5): they stay in it and are never shown. */
const bookingResources = require('./booking-resources');
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

const file = openJson('bookings.json', []);
const NOT_FOUND = refused(404, 'Booking not found');
const BAD_TIMES = refused(400, 'startTime/endTime must be valid, with endTime after startTime');
const TAKEN = refused(409, 'Controller position already booked for an overlapping time window');

const RANGE_SEPARATION_FT = 999;

const overlap = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;
const shown = () => file.get().filter(b => b.resourceType === 'controller' || b.resourceType === 'range');
const find = (id) => shown().find(b => b.id === id);

async function list() {
  return ok(shown());
}

async function get(id) {
  return ok(find(id) ?? null);
}

/* {startTime, endTime} as ISO times, or null when they make no window. */
function windowOf(startTime, endTime) {
  const start = new Date(startTime);
  const end = new Date(endTime);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return null;
  return { startTime: start.toISOString(), endTime: end.toISOString() };
}

/* The other bookings of the same resource in an overlapping window. */
function overlapping({ id, resourceType, resourceId, startTime, endTime }) {
  return shown().filter(b =>
    b.resourceType === resourceType && b.resourceId === resourceId && b.id !== id &&
    overlap(new Date(startTime), new Date(endTime), new Date(b.startTime), new Date(b.endTime)));
}

/* Books a controller position: one booking at a time. */
async function create({ resourceId, startTime, endTime, bookedBy }) {
  const resources = await bookingResources.get();
  if (resources.state !== 'OK') return refused(0, resources.reason);
  if (!bookingResources.resourceIn(resources.value, 'controller', resourceId)) return refused(404, 'Resource not found');
  const times = windowOf(startTime, endTime);
  if (!times) return BAD_TIMES;
  const wanted = { resourceType: 'controller', bookedBy, ...times, createdAt: new Date().toISOString(), resourceId };
  if (overlapping(wanted).length) return TAKEN;
  const booking = { id: file.nextId(), ...wanted };
  return file.put([...file.get(), booking]) || done(booking);
}

/* Range bookings may overlap when their altitudes are far enough apart. */
function rangeRefusal(booking, range) {
  const { altitude } = booking;
  if (!Number.isFinite(altitude) || altitude < range.minAltitude || altitude > range.maxAltitude) {
    return refused(400, 'altitude must be between ' + range.minAltitude + ' and ' + range.maxAltitude);
  }
  const conflict = overlapping(booking).find(b => Math.abs(altitude - b.altitude) < RANGE_SEPARATION_FT);
  return conflict ? refused(409, 'Range already booked at ' + conflict.altitude + 'ft in an overlapping time window — choose an altitude at least ' + RANGE_SEPARATION_FT + 'ft away') : null;
}

/* Changes what is given; `altitude` is a range booking's only. */
async function update(id, { startTime, endTime, altitude }) {
  const resources = await bookingResources.get();
  if (resources.state !== 'OK') return refused(0, resources.reason);
  const current = find(id);
  if (!current) return NOT_FOUND;
  const times = windowOf(startTime === undefined ? current.startTime : startTime, endTime === undefined ? current.endTime : endTime);
  if (!times) return BAD_TIMES;
  const resource = bookingResources.resourceIn(resources.value, current.resourceType, current.resourceId);
  if (!resource) return refused(404, 'Resource no longer exists');
  const booking = { ...current, ...times };
  if (current.resourceType === 'range') {
    if (altitude !== undefined) booking.altitude = Number(altitude);
    const refusal = rangeRefusal(booking, resource);
    if (refusal) return refusal;
  } else if (overlapping(booking).length) {
    return TAKEN;
  }
  return file.put(file.get().map(b => (b === current ? booking : b))) || done(booking);
}

async function remove(id) {
  const current = find(id);
  if (!current) return NOT_FOUND;
  return file.put(file.get().filter(b => b !== current)) || done({ id });
}

/* Removes the bookings of one resource. */
async function removeFor(type, resourceId) {
  const bookings = file.get();
  const rest = bookings.filter(b => !(b.resourceType === type && b.resourceId === resourceId));
  if (rest.length === bookings.length) return done({ removed: 0 });
  return file.put(rest) || done({ removed: bookings.length - rest.length });
}

module.exports = { list, get, create, update, remove, removeFor };
