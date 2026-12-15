'use strict';
/* Pilots' requests to be graded: open, then claimed by an instructor, and gone
   once graded (training-rules.js). A pilot has one at a time. */
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

const file = openJson('grading-requests.json', []);
const NOT_FOUND = refused(404, 'Grading request not found');

async function list() {
  return ok(file.get());
}

async function forPilot(pilot) {
  return ok(file.get().filter(r => r.pilot_id === pilot));
}

async function get(id) {
  return ok(file.get().find(r => r.id === id) ?? null);
}

/* `fields`: {pilot_id, pilot_name, pilot_callsign, module_id, module_title}. */
async function create(fields) {
  const requests = file.get();
  const active = requests.find(r => r.pilot_id === fields.pilot_id && (r.status === 'open' || r.status === 'claimed'));
  if (active) return refused(409, 'You already have an open grading request (id ' + active.id + ')');
  const request = {
    id: file.nextId(),
    ...fields,
    requested_at: new Date().toISOString(),
    status: 'open',
    claimed_by: null,
    claimed_by_name: null,
    discord_message_id: null,
  };
  return file.put([...requests, request]) || done(request);
}

/* Changes one request: `change(current)` gives the new fields, or a refusal. */
function edit(id, change) {
  const requests = file.get();
  const current = requests.find(r => r.id === id);
  if (!current) return NOT_FOUND;
  const fields = change(current);
  if (fields.ok === false) return fields;
  const request = { ...current, ...fields };
  return file.put(requests.map(r => (r === current ? request : r))) || done(request);
}

async function setMessageId(id, messageId) {
  return edit(id, () => ({ discord_message_id: messageId }));
}

async function claim(id, { sub, name }) {
  return edit(id, () => ({ status: 'claimed', claimed_by: sub, claimed_by_name: name }));
}

async function unclaim(id) {
  return edit(id, r => (r.status === 'claimed'
    ? { status: 'open', claimed_by: null, claimed_by_name: null }
    : refused(400, 'Request is not currently claimed')));
}

/* Removes the requests that match and answers them. */
function removeWhere(matches) {
  const requests = file.get();
  const removed = requests.filter(matches);
  if (!removed.length) return done([]);
  return file.put(requests.filter(r => !removed.includes(r))) || done(removed);
}

async function remove(id) {
  if (!file.get().some(r => r.id === id)) return NOT_FOUND;
  return removeWhere(r => r.id === id);
}

/* Closes the pilot's requests for a module, and those that name none. */
async function closeFor(pilot, moduleId) {
  return removeWhere(r => r.pilot_id === pilot && (r.module_id === moduleId || !r.module_id));
}

async function removePilot(pilot) {
  return removeWhere(r => r.pilot_id === pilot);
}

module.exports = { list, forPilot, get, create, setMessageId, claim, unclaim, remove, closeFor, removePilot };
