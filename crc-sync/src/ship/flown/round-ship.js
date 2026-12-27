'use strict';

// A shape in the ship's frame, flown round while she sails on: as places over the ground. Pure. The recovery tanker's patterns and the rescue helicopter's.
//   placing(shape, frameAt, plane) -> (at, s) => { x, y } | null     `shape` { nm: once round, at(s): { aheadNm, rightNm } }; `frameAt(at)` flown/frames.js's; NM on `plane` (plane.js)
//   stepOn(place, at, s, p, kt, sec) -> { s, p } | null               `sec` further round it at `kt` over the ground
//   roundFrom({ place, s, at, points, until, kt, detail }) -> [{ x, y, at }] | null      `points`, and on round it until then or until nobody knows where she is; null: not even at `at`
//       detail { stepSec, stepDeg, stepNm, turnDeg }: worked out so fine, a place after so much of a turn or so far, and where a turn begins and ends
//   between(p, q) NM · courseOf(p, q) degrees true

const { angleDiff } = require('../../flight-runtime/nav.js');

const RAD = Math.PI / 180;
const MIN_NM = 0.3; // no two places nearer together, also past a corner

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

function stepOn(place, at, s, p, kt, sec) {
  const want = kt * sec / 3600;
  let by = want;
  let q = null;
  for (let i = 0; i < 4; i++) {
    q = place(at + sec * 1000, s + by);
    if (!q) return null;
    by += want - between(p, q);
  }
  return { s: s + by, p: q };
}

function roundFrom({ place, s: from, at: since, points: before = [], until, kt, detail: { stepSec, stepDeg, stepNm, turnDeg } }) {
  const points = [...before];
  let [s, at] = [from, since];
  let p = place(at, s);
  if (!p) return null;
  if (points.length === 0) points.push({ ...p, at });
  let [last, lastCourse, was] = [p, null, null];
  let wasTurning = false;
  while (at < until) {
    const next = stepOn(place, at, s, p, kt, stepSec);
    if (!next) break;
    const course = courseOf(p, next.p);
    lastCourse ??= course;
    const isTurning = angleDiff(course, was ?? course) > turnDeg;
    if (was !== null && isTurning !== wasTurning && between(last, p) > MIN_NM) { points.push({ ...p, at }); [last, lastCourse] = [p, angleDiff(course, was) >= stepDeg ? course : was]; }
    [was, wasTurning] = [course, isTurning];
    ({ s, p } = next);
    at += stepSec * 1000;
    if ((angleDiff(course, lastCourse) >= stepDeg && between(last, p) > MIN_NM) || between(last, p) >= stepNm) { points.push({ ...p, at }); [last, lastCourse] = [p, course]; }
  }
  return points;
}

module.exports = { placing, stepOn, roundFrom, between, courseOf };
