'use strict';

// When a simulated aircraft on final is DCS's to land, and when its pilot goes around unasked (docs/superpowers/specs/
// 2026-12-25-ifr-arrivals-design.md §4, §5). The numbers are its type's (settings.js isApproach). Pure.
//   - DCS says yes to a landing it does not make: the wrong end by its own rule, another aircraft landing. It then speeds up and flies
//     a wide circle (every one of the trials was past SPEEDS_UP_KT or beside the course within 40 s). That is no landing any more
//   - DCS lands only what is lined up: near the final course and the glidepath, slow enough, between `releaseNm` and `lastReleaseNm`
//   - between `decideNm` and LAST_NM the pilot looks out: no landing clearance where a human works the tower (3-10-5), or a runway
//     that is not free. What moves on it may still be gone in time, a departure or the one that just landed, and counts only
//     near LAST_NM. Closer in nothing more is decided: a go-around from there swings far off the runway in DCS

const { onLine, turnTo } = require('../flight/approach-procedure.js');

const FT_PER_NM = 1852 / 0.3048;
const BESIDE_NM = 0.5;
const ACROSS_DEG = 30;
const HIGH_FT = 800;
const LAST_NM = 1;
const MOVING_NM = 1.15;
const MOVING_KT = 3;
const SPEEDS_UP_KT = 20;

/** Feet above the glidepath. */
function aboveFt(ac, alongNm, { thresholdFt, descent }) {
  return ac.levelFt - (thresholdFt + descent.tchFt + alongNm * FT_PER_NM * Math.tan(descent.angleDeg * Math.PI / 180));
}

/**
 * @param {object} ac an Aircraft (fly.js) with its approach leg
 * @param {object} procedure flight/approach-procedure.js's
 * @param {{ releaseNm, releaseMaxKt, lastReleaseNm }} numbers
 * @param {{ isTaken: boolean }} q whether DCS has the aircraft and can take a landing now
 * @returns {'NOT_YET'|'FIT'|'TOO_LATE'}
 */
function fitToLand(ac, procedure, { releaseNm, releaseMaxKt, lastReleaseNm }, { isTaken }) {
  const { alongNm, rightNm } = onLine(ac, procedure.threshold, procedure.courseTrue);
  if (ac.approach?.leg !== 'FINAL' || alongNm > releaseNm) return 'NOT_YET';
  const isLinedUp = Math.abs(rightNm) <= BESIDE_NM && Math.abs(turnTo(procedure.courseTrue, ac.course)) <= ACROSS_DEG;
  const isFit = isTaken && isLinedUp && aboveFt(ac, alongNm, procedure) <= HIGH_FT && ac.groundKt <= releaseMaxKt;
  if (alongNm < lastReleaseNm) return 'TOO_LATE';
  return isFit ? 'FIT' : 'NOT_YET';
}

/** Whether an aircraft DCS was given to land is leaving the approach instead (see the head). */
function isLeaving(ac, procedure, { releaseMaxKt }) {
  const { alongNm, rightNm } = onLine(ac, procedure.threshold, procedure.courseTrue);
  return ac.groundKt > releaseMaxKt + SPEEDS_UP_KT || Math.abs(rightNm) > BESIDE_NM || aboveFt(ac, Math.max(0, alongNm), procedure) > HIGH_FT;
}

/**
 * @param {number} alongNm to the threshold @param {{ decideNm: number }} numbers
 * @param {{ needsClearance: boolean, isCleared: boolean, onRunway: Array<{ groundSpeedKt: number|null }> }} q `needsClearance`: a human
 *   works the tower; `onRunway` alerts/runway-occupancy.js's for the runway, without the aircraft itself
 * @returns {'NO_CLEARANCE'|'RUNWAY_NOT_FREE'|null} why it goes around now
 */
function ownGoAround(alongNm, { decideNm }, { needsClearance, isCleared, onRunway }) {
  if (alongNm > decideNm || alongNm < LAST_NM) return null;
  if (needsClearance && !isCleared) return 'NO_CLEARANCE';
  const isInTheWay = ({ groundSpeedKt }) => alongNm <= MOVING_NM || (groundSpeedKt ?? 0) < MOVING_KT;
  return onRunway.some(isInTheWay) ? 'RUNWAY_NOT_FREE' : null;
}

module.exports = { aboveFt, fitToLand, isLeaving, ownGoAround };
