'use strict';

// Plane geometry of an airfield, metres east (x) and north (y) of its first threshold (network.js). Pure.

const { EARTH_RADIUS_M } = require('../geo.js');

const RAD = Math.PI / 180;

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** Degrees true from `a` to `b`. */
const bearing = (a, b) => ((Math.atan2(b.x - a.x, b.y - a.y) / RAD) + 360) % 360;
/** The angle between two directions, 0..180. */
const turnBetween = (a, b) => Math.abs(((b - a) % 360 + 540) % 360 - 180);
const between = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** The point of a-b nearest to `p`, `{ x, y, t, m }`: `t` 0..1 along it, `m` from it. */
function nearestOn(p, a, b) {
  const [ex, ey] = [b.x - a.x, b.y - a.y];
  const len2 = ex * ex + ey * ey;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / len2));
  const at = between(a, b, t);
  return { ...at, t, m: distance(p, at) };
}

/** Where `p` is on a runway of the layout: metres from end `a` along it, metres to its side, never negative. */
function onRunwayLine({ a, b }, p) {
  const len = distance(a, b);
  const [ux, uy] = [(b.x - a.x) / len, (b.y - a.y) / len];
  const [px, py] = [p.x - a.x, p.y - a.y];
  return { along: px * ux + py * uy, across: Math.abs(py * ux - px * uy), len };
}

/** A line with its corners rounded to `radiusM`, less where its legs are short; bends under `leastDeg` stay. */
function rounded(points, radiusM, leastDeg = 12) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const [a, p, b] = [points[i - 1], points[i], points[i + 1]];
    const turn = turnBetween(bearing(a, p), bearing(p, b));
    const back = Math.min(radiusM * Math.tan(Math.min(turn, 150) / 2 * RAD), distance(a, p) / 2, distance(p, b) / 2);
    if (turn < leastDeg || back < 1) { out.push(p); continue; }
    const [from, to] = [between(p, a, back / distance(a, p)), between(p, b, back / distance(p, b))];
    for (let k = 0; k <= 6; k += 1) { const t = k / 6; out.push(between(between(from, p, t), between(p, to, t), t)); }
  }
  return [...out, points.at(-1)];
}

/** The length of a line up to each of its points. */
function lengths(points) {
  const out = [0];
  for (let i = 1; i < points.length; i += 1) out.push(out[i - 1] + distance(points[i - 1], points[i]));
  return out;
}

/** How far along the line the nearest point to `p` is, and how far off it `p` is, `{ atM, offM }`; not before `fromM`. */
function alongLine(points, p, fromM = 0) {
  const at = lengths(points);
  let best = { atM: fromM, offM: Infinity };
  for (let i = 1; i < points.length; i += 1) {
    if (at[i] < fromM) continue;
    const near = nearestOn(p, points[i - 1], points[i]);
    const atM = Math.max(fromM, at[i - 1] + near.t * (at[i] - at[i - 1]));
    if (near.m < best.offM) best = { atM, offM: near.m };
  }
  return best;
}

/** The point `m` metres along the line. */
function pointAt(points, m) {
  let left = Math.max(0, m);
  for (let i = 1; i < points.length; i += 1) {
    const len = distance(points[i - 1], points[i]);
    if (left <= len && len > 0) return between(points[i - 1], points[i], left / len);
    left -= len;
  }
  return points.at(-1);
}

const toLatLon = (origin, { x, y }) => ({ lat: origin.lat + y / (RAD * EARTH_RADIUS_M), lon: origin.lon + x / (RAD * EARTH_RADIUS_M * Math.cos(origin.lat * RAD)) });

/** The same line without the points it does not need: none left out is farther than `offM` from it. */
function simpler(points, offM) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points.at(-1)];
  let [far, at] = [offM, 0];
  for (let i = 1; i < points.length - 1; i += 1) { const { m } = nearestOn(points[i], a, b); if (m > far) [far, at] = [m, i]; }
  return at === 0 ? [a, b] : [...simpler(points.slice(0, at + 1), offM).slice(0, -1), ...simpler(points.slice(at), offM)];
}

module.exports = { simpler, distance, bearing, turnBetween, nearestOn, onRunwayLine, rounded, lengths, alongLine, pointAt, toLatLon };
