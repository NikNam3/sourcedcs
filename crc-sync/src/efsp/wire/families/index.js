'use strict';

// The kept wire families (STATE-MODEL-PLAN-S2 Task 14, P3): the airspace registry and the station frequencies, in
// snapshot key order. Sign-on is efsp/positions-wire.js; every flight message is the flight wire's
// (src/flight-runtime/wire/). The Board's families (correlation, MARSA, runway status, carrier, release, ATO) are gone with
// the Board (docs/wip/state-model-s2/cut-list.md). See docs/wip/WIRE.md "How to add a family".
const FAMILIES = [
  require('./airspace'),
  require('./frequency'),
];

const byType = Object.fromEntries(FAMILIES.map((f) => [f.type, f]));
const byDeltaType = Object.fromEntries(FAMILIES.filter((f) => f.deltaType).map((f) => [f.deltaType, f]));
const bySnapshotKey = Object.fromEntries(FAMILIES.filter((f) => f.snapshotKey).map((f) => [f.snapshotKey, f]));
const REPLAY_KINDS = FAMILIES.map((f) => f.replayKind).filter(Boolean);

module.exports = { FAMILIES, byType, byDeltaType, bySnapshotKey, REPLAY_KINDS };
