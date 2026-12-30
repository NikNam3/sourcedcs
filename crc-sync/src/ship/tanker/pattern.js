'use strict';

// The tanker's two patterns round the moving ship, as a way over the ground (design §4). Pure.
//   SHAPES                 CIRCLE and RACETRACK in the ship's frame: { nm: once round, at(s): { aheadNm, rightNm } }, left-hand, over the ship on her course
//                          at s = 0
//   patternWay(q) -> Way | null     from where it is onto the pattern and round it, every place where the ship will have carried it by then
//   meeting(q)                      a turn, a line and a turn onto one place of a shape that sails on (home.js too)
//   onto(q) -> points | null        the same without its first point, for a way that goes on into a pattern (hawk.js)
// `frameAt(at)` says where the ship will be and the course the patterns are laid on, `{ lat, lon, courseDeg }`, or null when nobody knows; the way ends there.

const { angleDiff } = require('../../flight-runtime/nav.js');
const { planeAt } = require('../plane.js');
const { placing, stepOn, roundFrom, between, courseOf } = require('../flown/round-ship.js');
const { leftPath } = require('./left-path.js');
const { TANKER } = require('./tuning.js');

const CANDIDATES = 24;
const TURNS = TANKER.joinTurnsNm;
const MEET_MS = 1000;

function circle(r) {
  return { nm: 2 * Math.PI * r, at: (s) => ({ aheadNm: r * Math.sin(s / r), rightNm: r * Math.cos(s / r) - r }) };
}

function racetrack({ aheadNm, asternNm, abeamNm }) {
  const r = abeamNm / 2;
  const [leg, arc] = [aheadNm + asternNm, Math.PI * r];
  const nm = 2 * (leg + arc);
  const at = (place) => {
    const s = ((place + asternNm) % nm + nm) % nm;
    if (s < leg) return { aheadNm: s - asternNm, rightNm: 0 };
    if (s < leg + arc) { const q = (s - leg) / r; return { aheadNm: aheadNm + r * Math.sin(q), rightNm: r * Math.cos(q) - r }; }
    if (s < 2 * leg + arc) return { aheadNm: aheadNm - (s - leg - arc), rightNm: -abeamNm };
    const q = (s - 2 * leg - arc) / r;
    return { aheadNm: -asternNm - r * Math.sin(q), rightNm: -r - r * Math.cos(q) };
  };
  return { nm, at };
}

const SHAPES = Object.freeze({ CIRCLE: circle(TANKER.circleNm), RACETRACK: racetrack(TANKER.racetrack) });

/** The pose on the pattern at `s`, or null. */
function poseOn(place, at, s, kt) {
  const p = place(at, s);
  const next = p && stepOn(place, at, s, p, kt, TANKER.stepSec);
  return next && { ...p, h: courseOf(p, next.p) };
}

/** With turns of `r` onto that place of a shape, which moves on while it comes: { s, at, points }, or null when a turn more or less never agrees with it. */
function meeting({ from, now, place, s, r, kt }) {
  let [at, path] = [now, null];
  let isMet = false;
  for (let k = 0; k < 8 && !isMet; k++) {
    const pose = poseOn(place, at, s, kt);
    path = pose && leftPath(from, pose, r, r);
    if (!path) return null;
    const then = now + path.nm / kt * 3_600_000;
    isMet = Math.abs(then - at) < MEET_MS;
    at = then;
  }
  return isMet ? { s, at, points: path.points.map(p => ({ x: p.x, y: p.y, at: now + p.nm / kt * 3_600_000 })) } : null;
}

/** Where it comes onto the pattern: { s, at, points }. On it already it is the place just ahead, else the soonest of all the places it can turn onto. */
function joining({ from, now, shape, place, kt }) {
  let near = null;
  for (let s = 0; s < shape.nm; s += 0.1) { const p = place(now, s); if (p && (!near || between(from, p) < near.nm)) near = { s, nm: between(from, p) }; }
  if (!near) return null;
  if (near.nm < TANKER.onItNm && angleDiff(poseOn(place, now, near.s, kt)?.h ?? from.h + 180, from.h) < TANKER.onItDeg) {
    return { s: near.s + TANKER.leadNm, at: now + TANKER.leadNm / kt * 3_600_000, points: [] };
  }
  let best = null;
  for (let i = 0; i < CANDIDATES * TURNS.length; i++) {
    const met = meeting({ from, now, place, s: shape.nm * (i % CANDIDATES) / CANDIDATES, r: TURNS[Math.floor(i / CANDIDATES)], kt });
    if (met && (!best || met.at < best.at)) best = met;
  }
  return best;
}

/**
 * @param {{ kind, from: { lat, lon, courseDeg }, now, frameAt, forMin?, kt? }} q
 * @returns {{ lat, lon, at, kt }[]|null}
 */
function onto({ kind, from, now, frameAt, forMin = TANKER.lookMin, kt = TANKER.kt }) {
  const shape = SHAPES[kind];
  const plane = planeAt(from);
  const place = placing(shape, frameAt, plane);
  const start = joining({ from: { x: 0, y: 0, h: from.courseDeg }, now, shape, place, kt });
  if (!start) return null;
  const points = roundFrom({ place, ...start, until: now + forMin * 60_000, kt, detail: TANKER });
  return points && points.map(({ x, y, at: time }) => ({ ...plane.toLatLon({ x, y }), at: time, kt }));
}

function patternWay(q) {
  const points = onto(q);
  const { lat, lon } = q.from;
  return points && { kind: q.kind, points: [{ lat, lon, at: q.now, kt: q.kt ?? TANKER.kt }, ...points], goal: null };
}

module.exports = { SHAPES, meeting, onto, patternWay };
