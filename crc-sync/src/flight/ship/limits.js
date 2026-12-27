'use strict';

// The numbers of a ship's air plan and deck, in one place (state page machines W, D, L). Those without a paragraph are
// ours (`local`): CV NATOPS gives procedures, not lengths. Minutes, knots.

const LIMITS = Object.freeze({
  gapMin: 5,              // between two windows
  lockMin: 20,            // before a recovery its course and Marshal's radial stand still
  prepareMin: 20,         // before a recovery the landing area may be prepared
  lateMaxMin: 60,         // a window not open so long after its start is dropped
  minutes: Object.freeze({ min: 5, max: 120 }),
  usualMinutes: Object.freeze({ LAUNCH: 15, RECOVERY: 20, BOTH: 30 }),
  keptEnded: 6,           // windows that are over and still listed
  minWindKt: Object.freeze({ min: 15, max: 30, usual: 22 }), // down the landing area
  handKt: Object.freeze({ min: 5, max: 30 }),               // ordered by hand: from steerage way to her fastest
  stationNm: Object.freeze({ min: 1, max: 10, apartNm: 1 }), // an escort's, from the carrier and from each other (approved mockup)
  foulMin: Object.freeze({ min: 1, max: 60 }),
  hawkMin: 8,             // before the jet is at the deck the tanker is sent to it (measured: tanker design, rule 2)
  stack: Object.freeze({ lowest: Object.freeze({ caseOne: 20, other: 60 }), places: 9 }), // hundreds of feet, 1,000 ft apart: CV NATOPS 6.2, 6.4.1
  deltaMin: Object.freeze({ min: 4, max: 60 }),              // even (CV NATOPS 6.4.9)
});

const MINUTE_MS = 60_000;

module.exports = { LIMITS, MINUTE_MS };
