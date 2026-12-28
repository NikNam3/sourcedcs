'use strict';

// What an automatic Center does for an arrival (docs/superpowers/specs/2026-12-25-ifr-arrivals-design.md §6): the first duty that is
// due, read from the strip and the picture of the field (arrival-picture.js). Pure and without a memory, as center-duties.js is, whose
// duties come first where the way still leads into somebody else's airspace, a human approach's too. The acts are what a controller types.
//   1  landed, LANDED_S ago: it has said it is clear of the runway    ends the strip
//   2  went around GIVE_UP times with nobody sending it    VIA <the way it came, or an exit>, up again, then an overflight like any other
//   3  cleared for the approach, a human approach or a human tower within TOWER_NM that the strip offers    HO <it>, once
//   4  went around, or holding, too low for the start of the next one    the altitude there, or what the ground on a long way back asks for
//   5  the first of those waiting, nobody on an approach there, at its altitude, CLEAR_NM or less to the start, from any distance after a missed approach (its hold may lie farther off)    <fix> LO ILS <end> (4-8-1)
//   6  high for the way left                               lower (4-5-7): what the ground on its way and around it allows, the last the start's own
//                                                          altitude and STACK_FT for each arrival before it, one on the approach
//                                                          too: it may come back up there (4-5-1, 4-6-1); never through one below it
//   7  not cleared, HOLD_MIN or less to the start, or as good as there when it is its turn    H <fix> as published, EFC in 15 minutes (4-6-1), and again
// It comes down in FT_PER_NM from LEVEL_NM before the start. Over ground that is not known it goes no lower than that slope.

const { centerDuty, holdText, sameHold, isEfcNear } = require('./center-duties.js');

const GIVE_UP = 2;
const LANDED_S = 120;
const TOWER_NM = 15;
const CLEAR_NM = 25;
const HOLD_MIN = 5;
const AT_START_NM = 5;
const STACK_FT = 1000;
const LEVEL_NM = 20;
const FT_PER_NM = 200;
const STEP_FT = 4000;
const NEARLY = 0.95; // a picture has the true height, 105 ft less at 5,000 on 2026-12-27: the air's temperature
const OVER_GROUND_FT = 2000; // mountains (14 CFR 91.177 a 2 i)

const up = (ft, by) => Math.ceil(ft / by) * by;
const typed = (ft) => String(ft / 100).padStart(3, '0');

/** The lowest it may have now on its way to `targetFt` at the start fix. */
function lowestFt({ nmToStart, highestGroundFt }, targetFt) {
  const slopeFt = targetFt + Math.max(0, nmToStart - LEVEL_NM) * FT_PER_NM;
  return Math.max(targetFt, highestGroundFt === null ? up(slopeFt, 1000) : up(highestGroundFt + OVER_GROUND_FT, 1000));
}

/** Duty 6: the next altitude down, or null. */
function descent(picture, assignedFt, targetFt) {
  const { nmToStart, levelFt } = picture;
  if (assignedFt === null || assignedFt <= targetFt || levelFt - targetFt < (nmToStart - LEVEL_NM) * FT_PER_NM) return null;
  const nextFt = Math.max(lowestFt(picture, targetFt), picture.aboveOthersFt, up(picture.lowestHereFt ?? 0, 1000));
  return assignedFt - nextFt >= STEP_FT || (nextFt === targetFt && assignedFt > targetFt) ? { enter: typed(nextFt) } : null;
}

/** Duty 2: back over the fixes it came by, once around too often. */
function leave(q) {
  const { facts } = q.flight;
  const { backWay, cruiseFt, assignedFt } = q.picture;
  const isOnIt = facts.lateral.state !== 'MISSED_APPROACH' && facts.lateral.values.route?.join() === backWay.join();
  if (backWay.length && !isOnIt) return { enter: `VIA ${backWay.join(' ')}` };
  if (cruiseFt !== null && (assignedFt ?? 0) < cruiseFt) return { enter: typed(cruiseFt) };
  return centerDuty(q);
}

/** Duty 3: a human who is to have it on the approach, asked once. */
function handOn({ pos, requests, offers, picture: { approachPos, towerPos, nmToField } }) {
  const asked = (to) => requests.some(r => r.fact === 'control' && r.from === pos && r.to === to);
  const next = [approachPos, nmToField <= TOWER_NM ? towerPos : null].find(to => to !== null && !asked(to) && offers(to));
  return next ? { enter: `HO ${next}` } : null;
}

/** Duties 4 to 7, with nobody else's airspace on the way. */
function bringIn({ flight, picture, now }) {
  const { state, values: { hold } } = flight.facts.lateral;
  const { start, approach, before, isBusy, nmToStart, levelFt, assignedFt, minutesToStart, holdSide } = picture;
  const holding = state === 'HOLDING';
  if (!start) return holding && isEfcNear(hold, now) ? { enter: sameHold(hold, now) } : null;
  const startFt = up(start.minFt, 100);
  const targetFt = startFt + (before + Number(isBusy)) * STACK_FT;
  const isMissed = state === 'MISSED_APPROACH';
  const isFarBack = isMissed && nmToStart > CLEAR_NM;
  const backFt = isFarBack && picture.highestGroundFt !== null ? Math.max(startFt, up(picture.highestGroundFt + OVER_GROUND_FT, 1000)) : startFt;
  if ((isMissed || holding) && assignedFt !== null && assignedFt < backFt) return { enter: typed(backFt) };
  const isNext = before === 0 && !isBusy;
  // The missed approach's climb is flown first, and no higher until it is cleared again: the rest on the way back
  const isAtIt = isMissed ? levelFt >= Math.min(startFt, picture.missedFt) * NEARLY : assignedFt === startFt;
  if (isNext && isAtIt && (isMissed || nmToStart <= CLEAR_NM)) {
    return { enter: `${start.fix} ${start.name} ${approach.type} ${approach.runwayEnd}` };
  }
  const lower = descent(picture, assignedFt, targetFt);
  if (lower) return lower;
  if (holding && hold.fix === start.fix) return isEfcNear(hold, now) ? { enter: sameHold(hold, now) } : null;
  if (isNext ? nmToStart > AT_START_NM : minutesToStart > HOLD_MIN) return null;
  const { legNm = null, turns = 'R' } = start.hold ?? {};
  return { enter: holdText({ fix: start.fix, side: holdSide, turns, ...(legNm ? { leg: `${legNm}NM` } : {}) }, now) };
}

/**
 * @param {object} q center-duties.js's, and `picture` arrival-picture.js's
 * @returns {object|null} the first duty due, as centerDuty's
 */
function arrivalDuty(q) {
  const { pos, flight: { facts }, lostS, picture } = q;
  const { state, values } = facts.control;
  if (lostS === null && values.holder === pos && facts.surface.state === 'LANDED') return picture.landedS >= LANDED_S ? { end: true } : null;
  const isOffered = q.requests.some(r => r.fact === 'control' && ['OPEN', 'STANDING_BY'].includes(r.state));
  if (lostS !== null || state !== 'HELD' || values.holder !== pos || isOffered || facts.frequency.state === 'SENT') return centerDuty(q);
  if (picture.misses >= GIVE_UP) return leave(q);
  if (facts.lateral.state === 'APPROACH_CLEARED') return handOn(q);
  const { next } = q.way();
  const isOthers = next !== null && next !== picture.towerPos;
  return (isOthers ? centerDuty(q) : null) ?? bringIn(q);
}

module.exports = { arrivalDuty, GIVE_UP };
