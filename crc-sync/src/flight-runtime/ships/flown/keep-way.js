'use strict';

// Whether a way round the ship still holds, so that a new one is not sent. Pure.
//   planOf({ frameAt, altFt, now })     what a way depends on: its height and where the ship will be (ship/flown/frames.js), kept to see later that it has changed
//   holds(slot, s, limits) -> boolean   `slot` { way, plan, wayAt }, `s` as planOf's with `place` { lat, lon }, where it is
//       limits { offNm, lateSec: so far beside it or off its time is off; againMs: never sooner after the last one; endsMs: so near its end a new one is due;
//                movedNm, movedDeg: the ship will be so far from where the way has her }

const { haversineM } = require('../../../geo.js');
const { angleDiff } = require('../../nav.js');
const { MINUTE_MS } = require('../../../flight/ship/limits.js');
const { offWay } = require('../../../ship/flown/way.js');

const M_PER_NM = 1852;
const LOOKS_MIN = Object.freeze([5, 10, 15, 20]);

const nmBetween = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / M_PER_NM;

const planOf = ({ frameAt, altFt, now }) => ({ altFt, frames: LOOKS_MIN.map(min => ({ at: now + min * MINUTE_MS, frame: frameAt(now + min * MINUTE_MS) })).filter(l => l.frame) });

function hasChanged(plan, { frameAt, altFt, now }, { movedNm, movedDeg }) {
  return plan.altFt !== altFt || plan.frames.some(({ at, frame }) => {
    const is = at > now ? frameAt(at) : null;
    return is !== null && (nmBetween(is, frame) > movedNm || angleDiff(is.courseDeg, frame.courseDeg) > movedDeg);
  });
}

function holds({ way, plan, wayAt }, s, limits) {
  if (s.now - wayAt < limits.againMs) return true;
  const { offNm, lateSec } = offWay(way, s.place, s.now);
  const isOn = offNm <= limits.offNm && Math.abs(lateSec) <= limits.lateSec && way.points.at(-1).at - s.now > limits.endsMs;
  return isOn && !hasChanged(plan, s, limits);
}

module.exports = { planOf, holds, nmBetween };
