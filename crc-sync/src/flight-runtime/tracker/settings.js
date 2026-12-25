'use strict';

// The tracker's numbers (docs/adr/0213): config/tracker.json, a copy in state/ over it key by key, read once at startup.

const { readShipped, readLayer } = require('../../tuning-file');

const NAME = 'tracker.json';

/** @param {string} [override] a test's own file */
function loadTrackerSettings(override) {
  const shipped = readShipped(NAME);
  const merged = { ...shipped, ...(readLayer(NAME, override, shipped) || {}) };
  const out = Object.fromEntries(Object.entries(merged).filter(([key]) => !key.startsWith('_')));
  for (const [key, value] of Object.entries(out)) {
    if (!(typeof value === 'number' && value > 0)) throw new Error(`[tuning] ${NAME}: ${key} is not a positive number`);
  }
  return out;
}

module.exports = { loadTrackerSettings };
