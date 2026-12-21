'use strict';

// The kept wire families (STATE-MODEL-PLAN-S2 Task 14, P3): the station frequencies, and OPS's stereo filing (DES-STEREO §5).
// Airspace has its own wire (src/airspace/wire.js). Sign-on is efsp/positions-wire.js; every flight message is the flight wire's
// (src/flight-runtime/wire/). The Board's families (correlation, MARSA, runway status, carrier, release, ATO) are gone with
// the Board (docs/wip/state-model-s2/cut-list.md). See docs/wip/WIRE.md "How to add a family".
const FAMILIES = [
  require('./frequency'),
  require('./plan-file'),
];

const byType = Object.fromEntries(FAMILIES.map((f) => [f.type, f]));
const byDeltaType = Object.fromEntries(FAMILIES.filter((f) => f.deltaType).map((f) => [f.deltaType, f]));
const bySnapshotKey = Object.fromEntries(FAMILIES.filter((f) => f.snapshotKey).map((f) => [f.snapshotKey, f]));
const REPLAY_KINDS = FAMILIES.map((f) => f.replayKind).filter(Boolean);

module.exports = { FAMILIES, byType, byDeltaType, bySnapshotKey, REPLAY_KINDS };
