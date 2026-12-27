'use strict';

// The tanker's two patterns round the moving ship, as a way over the ground (design §4). Pure.
//   SHAPES                 CIRCLE and RACETRACK in the ship's frame: { nm: once round, at(s): { aheadNm, rightNm } }, left-hand, over the ship on her course
//                          at s = 0
//   patternWay(q) -> Way | null     from where it is onto the pattern and round it, every place where the ship will have carried it by then
//   onto(q) -> points | null        the same without its first point, for a way that goes on into a pattern (hawk.js)
// `frameAt(at)` says where the ship will be and the course the patterns are laid on, `{ lat, lon, courseDeg }`, or null when nobody knows; the way ends there.

const { angleDiff } = require('../../flight-runtime/nav.js');
const { planeAt } = require('../plane.js');
const { leftPath } = require('./left-path.js');
const { TANKER } = require('./tuning.js');

const RAD = Math.PI / 180;
const STEP_MS = TANKER.stepSec * 1000;
const CANDIDATES = 24;
const TURNS = TANKER.joinTurnsNm;
const MEET_MS = 1000;
const MIN_NM = 0.3; // no two places nearer together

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

/** (at, s) -> { x, y } on `plane`, or null. */
const placing = (shape, frameAt, plane) => (at, s) => {
  const f = frameAt(at);
  if (!f) return null;
  const { aheadNm: a, rightNm: b } = shape.at(s);
  const [sin, cos] = [Math.sin(f.courseDeg * RAD), Math.cos(f.courseDeg * RAD)];
  const { x, y } = plane.toXY(f);
  return { x: x + a * sin + b * cos, y: y + a * cos - b * sin };
};
const between = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
const courseOf = (p, q) => (Math.atan2(q.x - p.x, q.y - p.y) / RAD + 360) % 360;

/** One step round it at `kt` over the ground: { s, p }, or null. */
function stepOn(place, at, s, p, kt) {
  const want = kt * TANKER.stepSec / 3600;
  let by = want;
  let q = null;
  for (let i = 0; i < 4; i++) {
    q = place(at + STEP_MS, s + by);
    if (!q) return null;
    by += want - between(p, q);
  }
  return { s: s + by, p: q };
}

/** The pose on the pattern at `s`, or null. */
function poseOn(place, at, s, kt) {
  const p = place(at, s);
  const next = p && stepOn(place, at, s, p, kt);
  return next && { ...p, h: courseOf(p, next.p) };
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
    const [s, r] = [shape.nm * (i % CANDIDATES) / CANDIDATES, TURNS[Math.floor(i / CANDIDATES)]];
    let [at, path] = [now, null];
    let isMet = false; // the pattern moves on while it comes: a turn more or less may never agree with it
    for (let k = 0; k < 8 && !isMet; k++) {
      const pose = poseOn(place, at, s, kt);
      path = pose && leftPath(from, pose, r, r);
      if (!path) break;
      const then = now + path.nm / kt * 3_600_000;
      isMet = Math.abs(then - at) < MEET_MS;
      at = then;
    }
    if (isMet && (!best || at < best.at)) best = { s, at, points: path.points.map(p => ({ x: p.x, y: p.y, at: now + p.nm / kt * 3_600_000 })) };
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
  const points = [...start.points];
  let { s, at } = start;
  let p = place(at, s);
  if (!p) return null;
  if (points.length === 0) points.push({ ...p, at });
  let [last, lastCourse, before] = [p, null, null];
  let wasTurning = false;
  for (const until = now + forMin * 60_000; at < until;) {
    const next = stepOn(place, at, s, p, kt);
    if (!next) break;
    const course = courseOf(p, next.p);
    lastCourse ??= course;
    const isTurning = angleDiff(course, before ?? course) > TANKER.turnDeg;
    if (before !== null && isTurning !== wasTurning && between(last, p) > MIN_NM) { points.push({ ...p, at }); [last, lastCourse] = [p, before]; }
    [before, wasTurning] = [course, isTurning];
    ({ s, p } = next);
    at += STEP_MS;
    if (angleDiff(course, lastCourse) >= TANKER.stepDeg || between(last, p) >= TANKER.stepNm) { points.push({ ...p, at }); [last, lastCourse] = [p, course]; }
  }
  return points.map(({ x, y, at: time }) => ({ ...plane.toLatLon({ x, y }), at: time, kt }));
}

function patternWay(q) {
  const points = onto(q);
  const { lat, lon } = q.from;
  return points && { kind: q.kind, points: [{ lat, lon, at: q.now, kt: q.kt ?? TANKER.kt }, ...points], goal: null };
}

module.exports = { SHAPES, onto, patternWay };
