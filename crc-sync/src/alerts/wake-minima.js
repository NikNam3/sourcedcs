'use strict';

// The separation an aircraft on approach needs behind another to the same runway (STATE-MODEL-PLAN-S4-ALERTS Task 19):
// the larger of the CWT wake minimum, TBL 5-5-4 "Wake Turbulence Separation for On Approach" (JO 7110.65, 5-5-4 g,
// to exist when the leader is over the threshold), and the radar minimum (5-5-4 a, `radarNm` from alerting.json).
// QUOTED from faa.gov's JO 7110.65 chapter 5 section 5, read 2026-12-21 (the plan's "TBL 5-5-2" is that table's old
// number). A blank cell is no wake minimum.

// Leader row, follower columns A..I, in NM; null for a blank.
const COLUMNS = 'ABCDEFGHI';
const ON_APPROACH = Object.freeze({
  A: [null, 5, 6, 6, 7, 7, 7, 8, 8],
  B: [null, 3, 4, 4, 5, 5, 5, 5, 6],
  C: [null, null, null, null, 3.5, 3.5, 3.5, 5, 6],
  D: [null, 3, 4, 4, 5, 5, 5, 6, 6],
  E: [null, null, null, null, null, null, null, null, 4],
  F: [null, null, null, null, null, null, null, null, 4],
  G: [null, null, null, null, null, null, null, null, null],
  H: [null, null, null, null, null, null, null, null, null],
  I: [null, null, null, null, null, null, null, null, null],
});

/** @returns {number|null} TBL 5-5-4's minimum for `follower` behind `leader`, null for none */
function wakeNm(leader, follower) {
  const row = ON_APPROACH[leader];
  const col = COLUMNS.indexOf(follower);
  return row && col >= 0 ? row[col] : null;
}

/** @returns {number|null} the larger of wake and radar; null when either CWT is unknown (not monitored) */
function requiredNm(leader, follower, radarNm) {
  if (!ON_APPROACH[leader] || COLUMNS.indexOf(follower) < 0) return null;
  return Math.max(wakeNm(leader, follower) ?? 0, radarNm);
}

module.exports = { wakeNm, requiredNm };
