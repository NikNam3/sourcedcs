'use strict';

// Plane navigation for the track view (STATE-MODEL-PLAN-S2 Task 8): bearings, distances and the distance to a runway
// segment, on the sphere geo.js measures with. Pure. Angles in degrees true, distances in metres.

const geo = require('../geo');

const R_M = geo.EARTH_RADIUS_M;
const RAD = Math.PI / 180;
const M_PER_NM = 1852;

/** `deg` in [0, 360). */
const norm = (deg) => ((deg % 360) + 360) % 360;

/** The unsigned difference of two directions, 0..180. */
const angleDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

/** The initial great-circle bearing from `a` to `b`. */
const bearingDeg = (a, b) => geo.bearingDeg(a.lat, a.lon, b.lat, b.lon);

const distanceM = (a, b) => geo.haversineM(a.lat, a.lon, b.lat, b.lon);

/** `p` in metres east (x) and north (y) of `origin` (equirectangular: good to a few metres over a runway's length). */
function localM(origin, p) {
  return { x: (p.lon - origin.lon) * RAD * R_M * Math.cos(origin.lat * RAD), y: (p.lat - origin.lat) * RAD * R_M };
}

/** The distance from `p` to the segment `a`-`b` (its nearest point, the ends included). */
function segmentDistanceM(p, a, b) {
  const q = localM(a, p); const e = localM(a, b);
  const len2 = e.x * e.x + e.y * e.y;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (q.x * e.x + q.y * e.y) / len2));
  return Math.hypot(q.x - t * e.x, q.y - t * e.y);
}

module.exports = { M_PER_NM, norm, angleDiff, bearingDeg, distanceM, localM, segmentDistanceM };
