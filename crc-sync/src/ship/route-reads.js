'use strict';

// Reads of a Route (planner.js), for whoever orders the ship, shows her or plans round her. Pure; null where the route says nothing.
//   poseAt(route, at)          where she is to be: { lat, lon, courseDeg, kt }
//   aimAt(route, now, at)      the same as an order given at `now` may say it: while the deck is open she gets places straight ahead
//                              only, also beyond the end of the leg. Measured (design §5a): with the turn's places in her
//                              route DCS cuts the corner and she leaves her course before the window has closed
//   offTrack(route, ship, at)  { behindNm, rightNm } of her place on the route. Her speed is corrected by `behindNm`, never by the
//                              distance to the next point (measured: that made her sail an extra circle)
//   axisAt(route, at)          the course the formation is laid out on. It goes round to the next leg's while the deck is closed
//   carryOn(route, now)        what the next planRoute must know of this one: { run, kept, axisDeg }

const { norm } = require('../flight-runtime/nav.js');
const { MINUTE_MS } = require('../flight/ship/limits.js');
const { planeAt } = require('./plane.js');
const { SHIP } = require('./tuning.js');
const { RAD, step } = require('./track.js');

const segmentAt = (route, at) => route.segments.find(s => at >= s.fromAt && at < s.toAt) ?? null;

/** The place `nm` along a segment, or straight on beyond it. */
function along(route, segment, nm) {
  const plane = planeAt(route.middle);
  const pose = step({ ...plane.toXY(segment.from), h: segment.from.courseDeg }, segment.kind, nm);
  return { ...plane.toLatLon(pose), courseDeg: pose.h, kt: segment.kt };
}

const poseIn = (route, s, at) => along(route, s, s.nm * (at - s.fromAt) / (s.toAt - s.fromAt));

function poseAt(route, at) {
  const s = segmentAt(route, at);
  return s && poseIn(route, s, at);
}

function aimAt(route, now, at) {
  const s = segmentAt(route, now);
  return s?.isDeckLeg && at >= s.toAt ? poseIn(route, s, at) : poseAt(route, at);
}

function offTrack(route, ship, at) {
  const want = poseAt(route, at);
  if (!want || !ship) return null;
  const { x, y } = planeAt(want).toXY(ship);
  const [sin, cos] = [Math.sin(want.courseDeg * RAD), Math.cos(want.courseDeg * RAD)];
  return { behindNm: -(x * sin + y * cos), rightNm: x * cos - y * sin };
}

/** From one course towards another, the short way: at least the usual rate, faster when it has to be there in `inMin`. */
function goRound(fromDeg, toDeg, afterMin, inMin = Infinity) {
  const by = norm(toDeg - fromDeg + 180) - 180;
  const rate = Math.max(SHIP.axisDegPerMin, inMin > 0 ? Math.abs(by) / inMin : Infinity);
  return norm(fromDeg + Math.sign(by) * Math.min(Math.abs(by), rate * afterMin));
}

function axisAt(route, at) {
  let axis = route.axisDeg ?? route.legs[0]?.courseDeg ?? route.readyDeg;
  let since = route.plannedAt;
  for (const leg of route.legs) {
    if (at < leg.startAt) return goRound(axis, leg.courseDeg, (at - since) / MINUTE_MS, (leg.startAt - since) / MINUTE_MS);
    if (at < leg.closeAt) return leg.courseDeg;
    axis = leg.courseDeg;
    since = leg.closeAt;
  }
  return axis === null || route.readyDeg === null ? axis : goRound(axis, route.readyDeg, (at - since) / MINUTE_MS);
}

function carryOn(route, now) {
  if (!route) return { run: null, kept: null, axisDeg: null };
  const leg = route.legs.find(l => now < l.closeAt) ?? null;
  const isOnIt = leg !== null && now >= leg.startAt;
  return { run: isOnIt ? leg : null, kept: isOnIt ? null : leg, axisDeg: axisAt(route, now) };
}

module.exports = { poseAt, aimAt, offTrack, axisAt, carryOn };
