'use strict';

// The steps of one simulated aircraft from its parking place to its parking place (docs/superpowers/specs/2026-12-25-simulated-pilots-design.md §3,
// docs/adr/0221). The strip says
// what is cleared, DCS where the aircraft is; the step between them says what DCS was told. An order goes out when the step
// changes, never because a strip got a new version: after the release a new speed leaves the landing alone. Pure.
//   COLD          stands in its parking place, engines off
//   TAXIING_OUT   on the way to its runway over our taxiways (taxiing.js), held where its strip says
//   TAKING_OFF    DCS's own takeoff
//   FLYING        our points (dcs-pilot.js)
//   RELEASED      DCS's own landing on `end`
//   BREAKING_OFF  the way back to our points: DCS does not leave a landing at the first word, so they are sent again and again
//   ROLLING_OUT   DCS's own taxiing: off the runway by the way DCS takes, and to its own parking place where nobody is moved on our word
//   TAXIING_IN    to the parking place we chose, over our taxiways
//   PARKED        nothing; a while later it is gone
// Step { name, end, forS }, kept with the aircraft: without it a restart on short final would order the landing a second time.
// It breaks off when the strip says anything but the approach to `end`: one rule, so a new word needs none here.

const AGAIN_S = 5;
const BREAK_MOST_S = 60;
const STILL_S = 30;             // a taxiing aircraft stops for others too
const PARKED_S = 10 * 60;
const START_AGAIN_S = 10;
const STEPS = Object.freeze(['COLD', 'TAXIING_OUT', 'TAKING_OFF', 'FLYING', 'RELEASED', 'BREAKING_OFF', 'ROLLING_OUT', 'TAXIING_IN', 'PARKED']);
const FLYING = Object.freeze({ name: 'FLYING', end: null, forS: 0 });
const COLD = Object.freeze({ name: 'COLD', end: null, forS: 0 });

const to = (name, end = null) => ({ name, end, forS: 0 });
const answer = (step, order = null, missed = false) => ({ step, order, missed });

const NEXT = {
  COLD(step, { mayStart }) {
    return mayStart ? answer(to('TAXIING_OUT'), 'START') : answer(step);
  },
  TAXIING_OUT(step, { isOnItsWayUp, takesOff, isRefused }, dtS) {
    if (isOnItsWayUp) return answer(FLYING);
    if (takesOff) return answer(to('TAKING_OFF'));
    const isDue = Math.floor(step.forS / START_AGAIN_S) > Math.floor((step.forS - dtS) / START_AGAIN_S);
    return answer(step, isRefused && isDue ? 'START' : null);
  },
  TAKING_OFF(step, { isOnItsWayUp, isStopped }) {
    if (isOnItsWayUp) return answer(FLYING);
    return answer(isStopped ? to('TAXIING_OUT') : step);
  },
  FLYING(step, { clearedEnd, fit, goesAround }) {
    if (clearedEnd === null) return answer(step);
    if (fit === 'FIT') return answer(to('RELEASED', clearedEnd), 'LAND');
    return answer(step, null, fit === 'TOO_LATE' || goesAround);
  },
  RELEASED(step, { clearedEnd, isOnGround, goesAround, isRefused }) {
    if (isOnGround) return answer(to('ROLLING_OUT', step.end));
    const unasked = goesAround || isRefused;
    if (clearedEnd === step.end && !unasked) return answer(step);
    return answer(to('BREAKING_OFF', step.end), 'BREAK', clearedEnd === step.end);
  },
  BREAKING_OFF(step, { isOnGround, isFollowing }, dtS) {
    if (isOnGround) return answer(to('ROLLING_OUT', step.end));
    if (isFollowing || step.forS >= BREAK_MOST_S) return answer(FLYING);
    const isDue = Math.floor(step.forS / AGAIN_S) > Math.floor((step.forS - dtS) / AGAIN_S);
    return answer(step, isDue ? 'ROUTE' : null);
  },
  ROLLING_OUT(step, { stillS, canTaxi }) {
    if (canTaxi) return answer(to('TAXIING_IN', step.end));
    return answer(stillS >= STILL_S ? to('PARKED', step.end) : step);
  },
  TAXIING_IN(step, { stillS, isThere }) {
    return answer(isThere && stillS >= STILL_S ? to('PARKED', step.end) : step);
  },
  PARKED(step, { isPlayerNear }) {
    return answer(step, step.forS >= PARKED_S && !isPlayerNear ? 'REMOVE' : null);
  },
};

/**
 * @param {{ name: string, end: string|null, forS: number }} step
 * @param {object} seen `clearedEnd` the runway end of the strip's approach clearance or null; `fit` landing.js fitToLand's; `goesAround`
 *   its pilot does unasked; `isRefused` DCS did not take the landing, or does not make it; `isOnGround`; `isFollowing` it flies our points again;
 *   `stillS` how long it has stood off the runway; `isPlayerNear`; `canTaxi` it is off the runway and may be moved on our word; `isThere` in its
 *   parking place, or moved by nobody. Before it flies: `mayStart`, `takesOff` cleared for takeoff and past the hold line, `isStopped` no longer,
 *   `isOnItsWayUp` high enough for our points
 * @param {number} dtS since the last look
 * @returns {{ step, order: 'START'|'LAND'|'BREAK'|'ROUTE'|'REMOVE'|null, missed: boolean }} `missed`: the strip is to say it goes around
 */
function nextStep(step, seen, dtS) {
  const aged = { ...step, forS: step.forS + dtS };
  return NEXT[step.name](aged, seen, dtS);
}

/** Whether DCS flies it on its own: no way of ours, no outer edge, nothing crc-sync could take over. */
const isDcsOwn = ({ name }) => name !== 'FLYING' && name !== 'BREAKING_OFF';
/** Whether it has landed: no longer the strip's. */
const isDown = ({ name }) => ['ROLLING_OUT', 'TAXIING_IN', 'PARKED'].includes(name);
/** Whether it has yet to fly. */
const isOut = ({ name }) => ['COLD', 'TAXIING_OUT', 'TAKING_OFF'].includes(name);

module.exports = { STEPS, FLYING, COLD, nextStep, isDcsOwn, isDown, isOut };
