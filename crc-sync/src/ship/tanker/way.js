'use strict';

// A way the tanker is given, and where it is on it. Pure.
//   Way { kind: 'CIRCLE'|'RACETRACK'|'HAWK', points: [{ lat, lon, at, kt }], goal }   the first point is where it is; `at` mission ms, `kt` over the
//       ground to that point; `goal` the index of the place it has to be at in time, null in a pattern
//   offWay(way, place, now) -> { offNm, lateSec, leftNm }   how far beside it, how much behind its time, and how far to the goal (to the end without
//       one). It looks only at the part it can be on now, for the ways cross themselves

const { planeAt } = require('../plane.js');

const NEAR_MS = 180_000;

function offWay(way, place, now) {
  const { points } = way;
  const plane = planeAt(place);
  const at = points.map(plane.toXY);
  const lengthTo = (i) => Math.hypot(at[i].x - at[i - 1].x, at[i].y - at[i - 1].y);
  const isNear = (i) => points[i].at >= now - NEAR_MS && points[i - 1].at <= now + NEAR_MS;
  let best = null;
  for (let i = 1; i < points.length; i++) {
    if (!isNear(i) && i !== points.length - 1) continue;
    const [a, nm] = [at[i - 1], lengthTo(i)];
    const u = nm === 0 ? 1 : Math.max(0, Math.min(1, -(a.x * (at[i].x - a.x) + a.y * (at[i].y - a.y)) / nm ** 2));
    const offNm = Math.hypot(a.x + (at[i].x - a.x) * u, a.y + (at[i].y - a.y) * u);
    if (!best || offNm < best.offNm) best = { offNm, i, u, nm };
  }
  const end = way.goal ?? points.length - 1;
  let leftNm = best.i <= end ? best.nm * (1 - best.u) : 0;
  for (let i = best.i + 1; i <= end; i++) leftNm += lengthTo(i);
  const since = points[best.i - 1].at;
  return { offNm: best.offNm, lateSec: (now - since - best.u * (points[best.i].at - since)) / 1000, leftNm };
}

module.exports = { offWay };
