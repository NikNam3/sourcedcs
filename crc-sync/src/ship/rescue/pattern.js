'use strict';

// The plane guard's pattern beside the moving ship, as a way over the ground (docs/adr/0230). Pure.
//   SHAPE               in the ship's frame: { nm: once round, at(s): { aheadNm, rightNm } }. From the aft end of the inner leg (s = 0) forward along it, out on the forward line,
//                       round the arc and back in on the after line: right turns only
//   rescueWay(q) -> Way | null     from where it is onto the pattern and round it; q { from: { lat, lon }, now, frameAt }, `frameAt` flown/frames.js's; null: nobody knows where she will be
// It turns within a quarter of a mile, so a way onto it is straight lines, unlike the tanker's.

const { planeAt } = require('../plane.js');
const { placing, roundFrom, between } = require('../flown/round-ship.js');
const { RESCUE } = require('./tuning.js');

const RAD = Math.PI / 180;
const HOUR_MS = 3_600_000;
const CANDIDATES = 24;

function sector({ fromDeg, toDeg, abeamNm, arcNm }) {
  const on = (deg, nm) => ({ aheadNm: nm * Math.cos(deg * RAD), rightNm: nm * Math.sin(deg * RAD) });
  const [inFrom, inTo] = [abeamNm / Math.sin(fromDeg * RAD), abeamNm / Math.sin(toDeg * RAD)]; // where the inner leg meets the two lines
  const [aft, fore] = [on(toDeg, inTo), on(fromDeg, inFrom)];
  const [leg, out, arc, back] = [fore.aheadNm - aft.aheadNm, arcNm - inFrom, (toDeg - fromDeg) * RAD * arcNm, arcNm - inTo];
  const nm = leg + out + arc + back;
  const at = (place) => {
    const s = (place % nm + nm) % nm;
    if (s < leg) return { aheadNm: aft.aheadNm + s, rightNm: abeamNm };
    if (s < leg + out) return on(fromDeg, inFrom + s - leg);
    if (s < leg + out + arc) return on(fromDeg + (s - leg - out) / arcNm / RAD, arcNm);
    return on(toDeg, arcNm - (s - leg - out - arc));
  };
  return { nm, at };
}
const SHAPE = Object.freeze(sector(RESCUE));

/** The place, moving with her, as it is when it is reached from `from`: { x, y, at }, or null. */
function reach(from, placeAt) {
  let at = from.at;
  for (let i = 0; i < 12; i++) {
    const p = placeAt(at);
    if (!p) return null;
    const then = from.at + between(from, p) / RESCUE.kt * HOUR_MS;
    if (Math.abs(then - at) < 500) return { ...p, at: then };
    at = then;
  }
  return null;
}

/** Over which places it goes first: none from her starboard side. */
function roundHer({ frameAt, plane, now }) {
  const f = frameAt(now);
  const { x, y } = plane.toXY(f); // she is there, it is at 0, 0
  const [sin, cos] = [Math.sin(f.courseDeg * RAD), Math.cos(f.courseDeg * RAD)];
  const [aheadNm, rightNm] = [-x * sin - y * cos, -x * cos + y * sin];
  if (rightNm >= RESCUE.abeamNm - RESCUE.onItNm) return [];
  return aheadNm < RESCUE.asternNm[0][0] ? RESCUE.asternNm.slice(1) : RESCUE.asternNm;
}

/** Where it comes onto the pattern: { s, at, points }, or null. */
function joining({ now, frameAt, plane, place }) {
  const via = [];
  let from = { x: 0, y: 0, at: now };
  for (const [aheadNm, rightNm] of roundHer({ frameAt, plane, now })) {
    const still = placing({ at: () => ({ aheadNm, rightNm }) }, frameAt, plane);
    from = reach(from, (at) => still(at, 0));
    if (!from) return null;
    via.push(from);
  }
  if (via.length === 0) {
    let near = null;
    for (let s = 0; s < SHAPE.nm; s += 0.1) { const nm = between(from, place(now, s)); if (!near || nm < near.nm) near = { s, nm }; }
    if (near.nm < RESCUE.onItNm) return { s: near.s + RESCUE.leadNm, at: now + RESCUE.leadNm / RESCUE.kt * HOUR_MS, points: [] };
  }
  let best = null;
  for (let i = 0; i < CANDIDATES; i++) {
    const s = SHAPE.nm * i / CANDIDATES;
    const p = reach(from, (at) => place(at, s));
    if (p && (!best || p.at < best.at)) best = { s, at: p.at, points: [...via, p] };
  }
  return best;
}

function rescueWay({ from: { lat, lon }, now, frameAt }) {
  if (!frameAt(now)) return null;
  const { kt, lookMin, detail } = RESCUE;
  const plane = planeAt({ lat, lon });
  const place = placing(SHAPE, frameAt, plane);
  const start = joining({ now, frameAt, plane, place });
  const points = start && roundFrom({ place, ...start, until: now + lookMin * 60_000, kt, detail });
  return points && { kind: 'PLANE GUARD', points: [{ lat, lon, at: now, kt }, ...points.map(({ x, y, at }) => ({ ...plane.toLatLon({ x, y }), at, kt }))], goal: null };
}

module.exports = { SHAPE, rescueWay };
