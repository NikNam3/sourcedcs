'use strict';

// The steps of one simulated aircraft that lands (docs/superpowers/specs/2026-12-25-simulated-pilots-design.md §3). The strip says
// what is cleared, DCS where the aircraft is; the step between them says what DCS was told. An order goes out when the step
// changes, never because a strip got a new version: after the release a new speed leaves the landing alone. Pure.
//   FLYING        our points (dcs-pilot.js)
//   RELEASED      DCS's own landing on `end`
//   BREAKING_OFF  the way back to our points: DCS does not leave a landing at the first word, so they are sent again and again
//   ROLLING_OUT   DCS's own taxiing
//   PARKED        nothing; a while later it is gone
// Step { name, end, forS }, kept with the aircraft: without it a restart on short final would order the landing a second time.
// It breaks off when the strip says anything but the approach to `end`: one rule, so a new word needs none here.

const AGAIN_S = 5;
const BREAK_MOST_S = 60;
const STILL_S = 30;             // a taxiing aircraft stops for others too
const PARKED_S = 10 * 60;
const STEPS = Object.freeze(['FLYING', 'RELEASED', 'BREAKING_OFF', 'ROLLING_OUT', 'PARKED']);
const FLYING = Object.freeze({ name: 'FLYING', end: null, forS: 0 });

const to = (name, end = null) => ({ name, end, forS: 0 });
const answer = (step, order = null, missed = false) => ({ step, order, missed });

const NEXT = {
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
  ROLLING_OUT(step, { stillS }) {
    return answer(stillS >= STILL_S ? to('PARKED', step.end) : step);
  },
  PARKED(step, { isPlayerNear }) {
    return answer(step, step.forS >= PARKED_S && !isPlayerNear ? 'REMOVE' : null);
  },
};

/**
 * @param {{ name: string, end: string|null, forS: number }} step
 * @param {object} seen `clearedEnd` the runway end of the strip's approach clearance or null; `fit` landing.js fitToLand's; `goesAround`
 *   its pilot does unasked; `isRefused` DCS did not take the landing, or does not make it; `isOnGround`; `isFollowing` it flies our points again;
 *   `stillS` how long it has stood off the runway; `isPlayerNear`
 * @param {number} dtS since the last look
 * @returns {{ step, order: 'LAND'|'BREAK'|'ROUTE'|'REMOVE'|null, missed: boolean }} `missed`: the strip is to say it goes around
 */
function nextStep(step, seen, dtS) {
  const aged = { ...step, forS: step.forS + dtS };
  return NEXT[step.name](aged, seen, dtS);
}

/** Whether DCS flies it on its own: no way of ours, no outer edge, nothing crc-sync could take over. */
const isDcsOwn = ({ name }) => name !== 'FLYING' && name !== 'BREAKING_OFF';
/** Whether it has landed: no longer the strip's. */
const isDown = ({ name }) => name === 'ROLLING_OUT' || name === 'PARKED';

module.exports = { STEPS, FLYING, nextStep, isDcsOwn, isDown };
