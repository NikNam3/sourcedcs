'use strict';
/* The role labels in the order the roster sorts by, most senior first. */
const { openJson } = require('./json-store');
const { ok, done } = require('./answers');

const DEFAULT_ROLE_SORT_ORDER = ['Project Lead', 'Squadron Lead', 'Flight Lead', 'Element Lead', 'RIO', 'Pilot'];

const file = openJson('role-sort-order.json', null, {
  upgrade: raw => (Array.isArray(raw) ? raw : DEFAULT_ROLE_SORT_ORDER),
});

async function get() {
  return ok(file.get());
}

async function replace(labels) {
  return file.put(labels) || done(labels);
}

module.exports = { get, replace };
