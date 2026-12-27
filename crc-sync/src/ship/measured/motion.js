'use strict';

// What the carrier does (state page machine C), out of her course, her speed and the wind, once a second. Pure: the memory is handed
// in and out.
//   Motion { state, since, isWindAlarm, over, courses, isProven }
//     state        null in the first seconds, then ON_THE_WAY, TURNING, STEADYING or STEADY. LOST is presence.js's
//     since        when that state began
//     isWindAlarm  she was STEADY and the wind has left the limits (C5)
//     over         the wind over the landing area (wind-course.js deckWind), null when unknown
//     isProven     she has been STEADY on this course, so the 5 min are not asked for again
// Straight with the right wind she is STEADYING, also when she only speeds up on her course; before she was STEADY she falls back to
// ON_THE_WAY when the wind leaves. It leaves a little later than it comes (tuning.js). An unknown wind makes nobody STEADY and ends nothing.

const { angleDiff } = require('../../flight-runtime/nav.js');
const { deckWind, isWindRight } = require('../wind-course.js');
const { SHIP } = require('../tuning.js');

const SEC = 1000;

/** How far her course was from today's within the last `sec` seconds. */
const swing = (courses, at, courseDeg, sec) => Math.max(...courses.filter(c => at - c.at <= sec * SEC).map(c => angleDiff(c.courseDeg, courseDeg)));

function stateOf(was, { at, courseDeg, wasSteady }, courses, isRight) {
  if (at - courses[0].at < SHIP.turnLookSec * SEC && was.state === null) return { state: null, isProven: wasSteady };
  const isTurning = was.state === 'TURNING' ? swing(courses, at, courseDeg, SHIP.straightSec) >= SHIP.straightDeg
    : swing(courses, at, courseDeg, SHIP.turnLookSec) > SHIP.turningDeg;
  if (isTurning) return { state: 'TURNING', isProven: false };
  const { isProven } = was;
  if (isRight === null) return { state: ['TURNING', null].includes(was.state) ? 'ON_THE_WAY' : was.state, isProven };
  if (!isRight) return { state: isProven && ['STEADY', 'STEADYING'].includes(was.state) ? 'STEADYING' : 'ON_THE_WAY', isProven };
  const isSteady = isProven || was.state === 'STEADY' || (was.state === 'STEADYING' && at - was.since >= SHIP.steadyMin * 60 * SEC);
  return isSteady ? { state: 'STEADY', isProven: true } : { state: 'STEADYING', isProven };
}

/**
 * @param {Motion|null} was
 * @param {{ at, courseDeg, kt, wind: Wind|null, deckDeg, minWindKt, wasSteady }} now `wasSteady`: asked at her first measurement
 *   only: one of her windows runs, so she was steady before crc-sync started
 * @returns {Motion}
 */
function stepMotion(was, now) {
  const before = was ?? { state: null, since: now.at, courses: [], isProven: false };
  const courses = [...before.courses.filter(c => now.at - c.at <= SHIP.straightSec * SEC), { at: now.at, courseDeg: now.courseDeg }];
  const over = deckWind(now, now.wind, now.deckDeg);
  const slackKt = ['STEADYING', 'STEADY'].includes(before.state) && !(before.isProven && before.state === 'STEADYING') ? SHIP.windLeaveKt : SHIP.windEnterKt;
  const next = stateOf(before, was ? { ...now, wasSteady: before.isProven } : now, courses, isWindRight(over, now.minWindKt, slackKt));
  return { ...next, since: next.state === before.state ? before.since : now.at, isWindAlarm: next.state === 'STEADYING' && next.isProven, over, courses };
}

module.exports = { stepMotion };
