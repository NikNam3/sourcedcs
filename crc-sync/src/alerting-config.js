'use strict';

// The alerts' thresholds (docs/wip/STATE-MODEL-PLAN-S4-ALERTS.md), one section per kind. Shipped defaults in
// config/alerting.json; a copy in state/alerting.json overrides them key by key, so they can be tuned on the server
// without a release; an unknown key stops start-up (tuning-file.js).
//
// Read ONCE, at startup, and never written by code: a change takes effect on the next restart and never mid-session
// (docs/adr/0058 "Notes"). Do not add a setter, an API or a re-read without revisiting that note.

const { readShipped, readLayer } = require('./tuning-file');

const NAME = 'alerting.json';

/**
 * config/alerting.json is the only source of the numbers; a state/ copy (or the
 * `override` path a test passes) overrides it key by key. A missing shipped file
 * is a startup error naming it.
 */
function loadAlertingConfig(override) {
  const shipped = readShipped(NAME);
  const layer = readLayer(NAME, override, shipped) || {};
  const out = {};
  for (const [section, values] of Object.entries(shipped)) {
    if (section.startsWith('_')) continue;
    out[section] = { ...values, ...(layer[section] || {}) };
  }
  return out;
}

module.exports = { loadAlertingConfig };
