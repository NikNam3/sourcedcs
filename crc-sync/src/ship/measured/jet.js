'use strict';

// What one aircraft does at the ship (state page, "What DCS shows": A1 to A5, A10), out of its place in her frame (frame.js), once a
// second. Pure: the memory is handed in and out.
//   Jet { phase, at, hasLeftDeck, leftAt, hasLanded, passed, … }
//     phase        DECK      it stands or taxies on her deck; a catapult's stroke still counts
//                  AIR       anywhere else
//                  PATTERN   low on the downwind after the break, and through the turn to the final
//                  FINAL     lined up behind her inside 10 NM, near her glidepath or under it, slow and going down
//     hasLeftDeck  it took off from her and has not been on final or back since; `leftAt` when
//     hasLanded    it came out of the air to where it stands; false for one that stood there when it was first seen
//     passed       only in the second it is told: `{ touched }`, it went past the deck or away from the final. One that was on neither
//                  (800 ft for the break) passes nothing
// Heights are DCS's, whole metres, so a touch and a low wave off are told apart by them.

const { SHIP } = require('../tuning.js');

const SEC = 1000;
const J = SHIP.jet;
const RAD = Math.PI / 180;
const M_PER_NM = 1852;

const START = Object.freeze({ phase: 'AIR', hasLeftDeck: false, leftAt: null, hasLanded: false, passed: null,
  isAloft: false, next: null, since: null, awaySince: null, lowestM: null, nearestNm: null });
const FRESH = Object.freeze({ next: null, since: null, awaySince: null, lowestM: null, nearestNm: null });

const stands = (p) => p.isInHull && p.isAtDeck && (p.relKt ?? 0) < J.taxiKt;
const hasFlownOff = (p) => !p.isInHull && (p.kt ?? 0) > J.flyingKt;

/** How high over a slope of `deg` down to the deck. */
const over = (p, deg, restM) => p.altM - restM - Math.max(0, p.behindNm) * M_PER_NM * Math.tan(deg * RAD);

/** Behind her, in line, not too high and pointing at the deck; how fast it goes down is asked for only to begin. */
function isLinedUp(p, restM) {
  if (p.offDeg === null || p.behindNm <= 0 || p.behindNm > J.finalNm || p.offDeg > J.finalCourseDeg) return false;
  if (over(p, J.topDeg, restM) > J.topM || (p.kt ?? 0) > J.approachKt) return false;
  return Math.abs(p.acrossM) / M_PER_NM <= Math.max(J.finalHalfNm, p.behindNm * Math.tan(J.finalWedgeDeg * RAD));
}
const beginsFinal = (p, restM) => isLinedUp(p, restM) && p.climbMs < -J.sinkMs && (p.relKt ?? 0) > J.taxiKt;
const beginsPattern = (p) => p.offDeg !== null && p.offDeg >= J.downwindDeg && p.acrossM < 0 && p.rangeNm <= J.patternNm && p.altM <= J.patternM && !p.isInHull;
const isInTurn = (p) => p.rangeNm <= J.patternNm + 1 && p.altM <= J.patternM;
const isPastHer = (p, lengthM) => p.alongM > lengthM / 2 && p.rangeNm <= 1 && p.offDeg !== null && p.offDeg <= 2 * J.finalCourseDeg;

/** Which phase begins here, or null, and how long it must be so. */
function begins(phase, p, restM) {
  if (phase === 'DECK') return hasFlownOff(p) ? { phase: 'AIR', sec: J.leftSec } : null;
  if (stands(p)) return { phase: 'DECK', sec: J.deckSec };
  if (phase !== 'FINAL' && beginsFinal(p, restM)) return { phase: 'FINAL', sec: J.beginSec };
  if (phase === 'AIR' && beginsPattern(p)) return { phase: 'PATTERN', sec: J.beginSec };
  return null;
}

/** The lowest it was over the landing area on this approach. */
const lowest = (was, p) => (p.isInHull && p.isInLandingArea ? Math.min(was.lowestM ?? Infinity, p.altM) : was.lowestM);

/** An approach that ends other than on deck: `{ passed }`, or null while it goes on. */
function approachOver({ phase, at, awaySince, lowestM, nearestNm }, p, { restM, landingArea }) {
  if (lowestM !== null && p.alongM > landingArea.lengthM / 2) return { passed: { touched: lowestM <= restM + J.touchM } };
  if (phase === 'PATTERN' && isPastHer(p, landingArea.lengthM)) return { passed: { touched: false } };
  if (phase === 'PATTERN') return isInTurn(p) ? null : { passed: null };
  if (awaySince === null || at - awaySince < J.awaySec * SEC) return null;
  return { passed: nearestNm <= J.passNm ? { touched: false } : null };
}

/** What a phase that begins says about the deck. */
function entered({ isAloft }, phase, at) {
  if (phase === 'DECK') return { phase, hasLanded: isAloft, isAloft: false, hasLeftDeck: false, leftAt: null };
  if (phase === 'AIR') return { phase, hasLanded: false, isAloft: true, hasLeftDeck: true, leftAt: at };
  return { phase, hasLeftDeck: false };
}

/**
 * @param {Jet|null} was
 * @param {Place} p frame.js's
 * @param {number} at wall ms
 * @param {{ shape: { restM, landingArea: { lengthM } } }} deck
 * @returns {Jet}
 */
function stepJet(was, p, at, deck) {
  const now = { ...(was ?? { ...START, phase: stands(p) ? 'DECK' : 'AIR' }), at, passed: null };
  if (now.phase !== 'DECK' && !stands(p) && (p.kt ?? 0) > J.flyingKt) now.isAloft = true;
  if (['PATTERN', 'FINAL'].includes(now.phase) && !stands(p)) {
    now.lowestM = lowest(now, p);
    now.nearestNm = Math.min(now.nearestNm ?? Infinity, Math.abs(p.behindNm));
    const isAway = now.phase === 'FINAL' && !p.isInHull && (!isLinedUp(p, deck.shape.restM) || (p.climbMs > J.climbMs && over(p, J.slopeDeg, deck.shape.restM) > J.climbM));
    now.awaySince = isAway ? now.awaySince ?? at : null;
    const end = approachOver(now, p, deck.shape);
    if (end) return { ...now, ...FRESH, phase: 'AIR', passed: end.passed };
  }
  const next = begins(now.phase, p, deck.shape.restM);
  if (!next) return { ...now, next: null, since: null };
  const since = now.next === next.phase ? now.since : at;
  return at - since < next.sec * SEC ? { ...now, next: next.phase, since } : { ...now, ...FRESH, ...entered(now, next.phase, at) };
}

module.exports = { stepJet };
