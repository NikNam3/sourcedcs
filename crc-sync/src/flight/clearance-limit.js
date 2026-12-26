'use strict';

// A clearance limit short of the end of the route (4-6-1; 4-6-2 a note; AIM 5-3-8): the aircraft holds there, on the course it came
// by, right turns, until it is cleared on. A limit that is the route's last fix holds one that is to land (its field is still ahead)
// and nobody else: the overflights are cleared to their last fix, at the edge of the airspace, and fly out over it. Pure.

const { bearingDeg } = require('../geo.js');

const SIDES = Object.freeze(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);

/** @returns {string|null} the limit when it is a fix of the lateral route with a known fix after it */
function shortLimitOf(facts, pointOf) {
  const limit = facts?.clearance?.values.limit ?? null;
  const route = facts?.lateral?.values.route ?? [];
  const i = limit === null ? -1 : route.indexOf(limit);
  return i >= 0 && pointOf(limit) && route.slice(i + 1).some(name => pointOf(name)) ? limit : null;
}

/** The limit a simulated aircraft holds at, or null. `isToLand`: it is made to land at a field, so its route ends short of it. */
function holdLimitOf(facts, pointOf, isToLand) {
  const limit = facts?.clearance?.values.limit ?? null;
  const isLast = isToLand && limit !== null && facts?.lateral?.values.route?.at(-1) === limit && pointOf(limit);
  return isLast ? limit : shortLimitOf(facts, pointOf);
}

/** The last known fix of the route when the clearance ends short of it, else null. */
const routeEndPast = (facts, pointOf) =>
  (shortLimitOf(facts, pointOf) === null ? null : facts.lateral.values.route.findLast(name => pointOf(name)));

/** The hold there, as lateral-args.js keeps one. `dir` is null with no known fix before the limit. */
function limitHold(route, limit, pointOf) {
  const before = pointOf(route.slice(0, route.indexOf(limit)).findLast(name => pointOf(name)));
  const fix = pointOf(limit);
  const dir = before ? SIDES[Math.round(bearingDeg(fix.lat, fix.lon, before.lat, before.lon) / 45) % 8] : null;
  return { fix: limit, dir, legNm: null, legMin: null, turns: 'R', efc: null, noDelay: false, via: null };
}

module.exports = { shortLimitOf, holdLimitOf, routeEndPast, limitHold };
