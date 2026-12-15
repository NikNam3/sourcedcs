'use strict';
/* What can be booked besides the registry's airspaces, and the Discord channel
   for the notices: {ranges: [{id, name, frequency, minAltitude, maxAltitude}],
   controllers: [{id, name, frequency}], notifyChannelId}. The ranges are legacy
   (docs/adr/0098): changed and deleted, never made. Removing one with its
   bookings: booking-rules.js. */
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

const file = openJson('booking-resources.json', {}, {
  upgrade: raw => ({ ...raw, ranges: raw.ranges || [], controllers: raw.controllers || [], notifyChannelId: raw.notifyChannelId || '' }),
});
const NO_CONTROLLER = refused(404, 'Controller position not found');
const NO_RANGE = refused(404, 'Range not found');

async function get() {
  return ok(file.get());
}

/* The resource a booking is for, out of what get() gave, or undefined. */
function resourceIn(resources, type, id) {
  return (type === 'range' ? resources.ranges : resources.controllers).find(r => r.id === id);
}

async function setChannel(notifyChannelId) {
  return file.put({ ...file.get(), notifyChannelId }) || done({ notifyChannelId });
}

async function createController(controller) {
  const resources = file.get();
  if (resources.controllers.some(c => c.id === controller.id)) return refused(409, 'Controller position ID already exists');
  return file.put({ ...resources, controllers: [...resources.controllers, controller] }) || done(controller);
}

/* A field the patch gives as undefined stays. */
async function updateController(id, { name, frequency }) {
  const resources = file.get();
  const current = resources.controllers.find(c => c.id === id);
  if (!current) return NO_CONTROLLER;
  const next = { ...current, name: name ?? current.name, frequency: frequency ?? current.frequency };
  return file.put({ ...resources, controllers: resources.controllers.map(c => (c === current ? next : c)) }) || done(next);
}

async function removeController(id) {
  const resources = file.get();
  if (!resources.controllers.some(c => c.id === id)) return NO_CONTROLLER;
  return file.put({ ...resources, controllers: resources.controllers.filter(c => c.id !== id) }) || done({ id });
}

async function updateRange(id, { name, frequency, minAltitude, maxAltitude }) {
  const resources = file.get();
  const current = resources.ranges.find(r => r.id === id);
  if (!current) return NO_RANGE;
  const next = { ...current, name: name ?? current.name, frequency: frequency ?? current.frequency };
  if (minAltitude !== undefined || maxAltitude !== undefined) {
    next.minAltitude = minAltitude ?? current.minAltitude;
    next.maxAltitude = maxAltitude ?? current.maxAltitude;
    if (!Number.isFinite(next.minAltitude) || !Number.isFinite(next.maxAltitude) || next.minAltitude >= next.maxAltitude) {
      return refused(400, 'minAltitude must be a number less than maxAltitude');
    }
  }
  return file.put({ ...resources, ranges: resources.ranges.map(r => (r === current ? next : r)) }) || done(next);
}

async function removeRange(id) {
  const resources = file.get();
  if (!resources.ranges.some(r => r.id === id)) return NO_RANGE;
  return file.put({ ...resources, ranges: resources.ranges.filter(r => r.id !== id) }) || done({ id });
}

module.exports = {
  get, resourceIn, setChannel, createController, updateController, removeController, updateRange, removeRange,
};
