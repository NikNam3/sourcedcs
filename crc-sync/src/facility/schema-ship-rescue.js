'use strict';

// A ship's `rescueHelicopter` in a facility file (optional; docs/adr/0230): the plane guard helicopter crc-sync flies from her. Without it she has none. Pure;
// schema-ships.js calls it.
//
//   "rescueHelicopter": { "orders": false, "type": "SH-60B", "side": "612", "callsign": "ANGEL51", "mhz": 307.5 }
//
//   orders   true: DCS is told. false: nothing is put on her deck
//   type     its DCS unit type · side  its number, also that of the wing's own helicopter (`deckPlan.airWing`): it is the same one
// It stands where her deck plan says (`rescueSpot`), so she must have a `deckPlan`. It appears only when she stands in the mission file.

const PLANS = require('../flight/ship/deck/plans/index.js');
const { keysProblem, checkFlown, checkNamed } = require('./schema-ship-flown.js');

const KEYS = Object.freeze(['orders', 'type', 'side', 'callsign', 'mhz']);

/** @returns {string|null} the first problem of `rescueHelicopter`, or null (also without one) */
function checkRescue(at, rescue, deckPlan) {
  if (rescue === undefined) return null;
  const problem = keysProblem(at, rescue, KEYS) ?? checkFlown(at, rescue) ?? checkNamed(at, rescue);
  if (problem) return problem;
  return PLANS[deckPlan?.plan]?.helicopters ? null : `${at}: the ship needs a deckPlan with a spot for it`;
}

module.exports = { checkRescue };
