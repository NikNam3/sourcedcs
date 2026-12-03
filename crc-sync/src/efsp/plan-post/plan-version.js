'use strict';

// A filed plan's version (DES-V26 §3.3, ruling I2 of the v2.6.0 piece 1 review): what a PLAN CHANGED or PLAN CANCELLED
// note was raised for (`planRef.noted`) and what a controller acknowledged with a Block edit (`planRef.acked`). Two
// versions are the same plan when its real P-time, callsign and amend time match, or both are gone (plan-ref.js).

const { realDepartureMs } = require('./plan-time');
const { GONE_VERSION } = require('../plan-ref');

/** The version of a plan in a fresh answer, or GONE_VERSION for a plan no longer filed (null). */
function planVersionOf(plan) {
  if (!plan) return { ...GONE_VERSION };
  return { realDepUtc: realDepartureMs(plan), aircraftId: plan.aircraftId ?? null, amendedAt: plan.amendedAt ?? null, gone: false };
}

module.exports = { planVersionOf };
