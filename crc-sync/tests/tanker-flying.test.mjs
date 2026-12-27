// Where the recovery tanker flies: circle and racetrack round the sailing ship, and the hawk (src/ship/tanker/, ADR 0225). A tanker of its own, no faster round a
// corner than DCS's, flies each way here, and its place is measured from the ship.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { patternWay, SHAPES } = require('../src/ship/tanker/pattern.js');
const { hawkWay, goalOf } = require('../src/ship/tanker/hawk.js');
const { offWay } = require('../src/ship/tanker/way.js');
const { leftPath } = require('../src/ship/tanker/left-path.js');
const { giveOf, isLow, minutesToDeck } = require('../src/ship/tanker/give.js');
const { planeAt } = require('../src/ship/plane.js');
const { projectPos } = require('../src/geo.js');

const NOW = Date.UTC(2020, 5, 1, 12);
const MIN = 60_000;
const RAD = Math.PI / 180;
const START = { lat: 35, lon: 34.8 };
const moved = (p, deg, nm) => { const [lat, lon] = projectPos(p.lat, p.lon, deg, nm * 1852); return { lat, lon }; };
const off = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

/** A ship sailing straight at 22 kt; with `turn`, her course goes round by that much a minute from minute 5 on, 120 degrees in all. */
function shipOn(courseDeg, turn = 0) {
  const track = [{ ...START, courseDeg }];
  for (let sec = 10; sec <= 4000; sec += 10) {
    const c = courseDeg + Math.max(0, Math.min(120, turn * (sec / 60 - 5)));
    track.push({ ...moved(track.at(-1), c, 22 * 10 / 3600), courseDeg: c % 360 });
  }
  return (at) => {
    const i = (at - NOW) / 10_000;
    const [a, b] = [track[Math.floor(i)], track[Math.floor(i) + 1]];
    if (!a || !b) return null;
    const u = i - Math.floor(i);
    return { lat: a.lat + (b.lat - a.lat) * u, lon: a.lon + (b.lon - a.lon) * u, courseDeg: a.courseDeg + (off(b.courseDeg, a.courseDeg) * u) };
  };
}
/** { aheadNm, rightNm } of a place from the ship. */
function fromShip(f, p) {
  const { x, y } = planeAt(f).toXY(p);
  const [s, c] = [Math.sin(f.courseDeg * RAD), Math.cos(f.courseDeg * RAD)];
  return { aheadNm: x * s + y * c, rightNm: x * c - y * s };
}
/** Flies the way second by second: to the next place, at most 2.6 degrees a second round (30 degrees of bank), on to the one after when it is near or past. */
function* fly(way, courseDeg) {
  let p = { ...way.points[0], courseDeg };
  let i = 1;
  for (let at = NOW; i < way.points.length; at += 1000) {
    const to = way.points[i];
    const { x, y } = planeAt(p).toXY(to);
    const nm = to.kt / 3600;
    const by = ((Math.atan2(x, y) / RAD - p.courseDeg + 540) % 360 + 360) % 360 - 180;
    if (Math.hypot(x, y) < 0.15 || (Math.hypot(x, y) < 1.5 && Math.abs(by) > 90)) { i++; at -= 1000; continue; }
    const c = (p.courseDeg + Math.max(-2.6, Math.min(2.6, by)) + 360) % 360;
    p = { ...moved(p, c, nm), courseDeg: c };
    yield { at: at + 1000, p, i };
  }
}
const distanceTo = (shape, q) => { let best = Infinity; for (let s = 0; s < shape.nm; s += 0.05) { const p = shape.at(s); best = Math.min(best, Math.hypot(p.aheadNm - q.aheadNm, p.rightNm - q.rightNm)); } return best; };

test('the two shapes: over the ship on her course, left-hand, no larger than the manual says', () => {
  const span = (shape) => { const all = Array.from({ length: 600 }, (_, i) => shape.at(shape.nm * i / 600)); return ['aheadNm', 'rightNm'].map(k => [Math.min(...all.map(p => p[k])), Math.max(...all.map(p => p[k]))].map(v => Math.round(v * 10) / 10)); };
  assert.deepEqual(span(SHAPES.CIRCLE), [[-2.5, 2.5], [-5, 0]]);
  assert.deepEqual(span(SHAPES.RACETRACK), [[-5, 10], [-4, 0]]);
  for (const shape of Object.values(SHAPES)) {
    assert.deepEqual([shape.at(0).aheadNm, shape.at(0).rightNm].map(v => Math.abs(Math.round(v * 1e6))), [0, 0]);
    assert.ok(shape.at(0.1).aheadNm > 0.09, 'on her course');
    for (let s = 0; s < shape.nm; s += 0.1) { const [a, b] = [shape.at(s), shape.at(s + 0.1)]; assert.ok(Math.abs(Math.hypot(a.aheadNm - b.aheadNm, a.rightNm - b.rightNm) - 0.1) < 0.002, `${s}`); }
  }
});

for (const kind of ['CIRCLE', 'RACETRACK']) {
  test(`the ${kind} round a sailing ship, also while she turns`, () => {
    for (const [course, turn, most] of [[240, 0, 0.15], [20, 0, 0.15], [240, 4, 0.3]]) {
      const frameAt = shipOn(course, turn);
      const from = { ...moved(START, course, 0.3), courseDeg: course };
      const way = patternWay({ kind, from, now: NOW, frameAt });
      assert.ok(way.points.at(-1).at >= NOW + 23 * MIN && way.points.length < 125, `${way.points.length} places`);
      let [worst, over] = [0, 0];
      let last = null;
      for (const { at, p } of fly(way, course)) {
        const q = fromShip(frameAt(at), p);
        worst = Math.max(worst, distanceTo(SHAPES[kind], q));
        if (last && last.aheadNm < 0 && q.aheadNm >= 0 && q.rightNm > -0.5) { over++; assert.ok(off(p.courseDeg, frameAt(at).courseDeg) < 15, `minute ${(at - NOW) / MIN} of ${course}/${turn}: ${p.courseDeg.toFixed(0)} over her on ${frameAt(at).courseDeg.toFixed(0)}, ${q.rightNm.toFixed(2)}`); }
        last = q;
      }
      assert.ok(worst < most, `${course} ${turn}: ${worst.toFixed(2)} NM beside it`);
      assert.ok(over >= (kind === 'CIRCLE' ? 4 : 2), `${over} times over her`);
    }
  });
}

test('from anywhere and any heading it comes onto the pattern within a few minutes, turning left', () => {
  const frameAt = shipOn(240);
  for (const kind of ['CIRCLE', 'RACETRACK']) {
    for (let b = 0; b < 360; b += 60) for (const nm of [1, 4, 12]) for (let h = 0; h < 360; h += 90) {
      const way = patternWay({ kind, from: { ...moved(START, b, nm), courseDeg: h }, now: NOW, frameAt });
      let onAt = null;
      let [worst, when] = [0, 0];
      for (const { at, p } of fly(way, h)) {
        const d = distanceTo(SHAPES[kind], fromShip(frameAt(at), p));
        if (onAt === null && at > NOW + 20_000 && d < 0.1) onAt = at;
        if (at > NOW + 11 * MIN && d > worst) { worst = d; when = at; }
      }
      assert.ok(worst < 0.2, `${kind} from ${b}/${nm} heading ${h}: ${worst.toFixed(2)} in minute ${((when - NOW) / MIN).toFixed(1)} of ${((way.points.at(-1).at - NOW) / MIN).toFixed(1)}`);
    }
  }
});

test('the times of a way are the times it is flown', () => {
  const frameAt = shipOn(240);
  const way = patternWay({ kind: 'CIRCLE', from: { ...moved(START, 330, 4), courseDeg: 90 }, now: NOW, frameAt });
  for (const { at, p } of fly(way, 90)) {
    if (at > NOW + 20 * MIN) break;
    const { offNm, lateSec } = offWay(way, p, at);
    assert.ok(offNm < 0.2 && Math.abs(lateSec) < 15, `minute ${(at - NOW) / MIN}: ${offNm.toFixed(2)} NM, ${lateSec.toFixed(0)} s`);
  }
});

test('nobody knows where the ship will be: the way ends there, and there is none without her', () => {
  const sails = shipOn(240);
  const from = { ...START, courseDeg: 240 };
  const way = patternWay({ kind: 'CIRCLE', from, now: NOW, frameAt: (at) => (at < NOW + 10 * MIN ? sails(at) : null) });
  assert.ok(way.points.at(-1).at <= NOW + 10 * MIN && way.points.at(-1).at > NOW + 8 * MIN);
  assert.equal(patternWay({ kind: 'CIRCLE', from, now: NOW, frameAt: () => null }), null);
});

test('left turn, line, left turn: never longer flown than said, and it ends where it should', () => {
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const r = (k) => Math.abs(Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1; // the same numbers every time
    const [from, to] = [{ x: 0, y: 0, h: r(1) * 360 }, { x: r(2) * 20 - 10, y: r(3) * 20 - 10, h: r(4) * 360 }];
    const path = leftPath(from, to, 2 + r(5) * 3, 2 + r(6) * 3);
    if (!path) continue;
    n++;
    let [sum, at] = [0, from];
    for (const p of path.points) { sum += Math.hypot(p.x - at.x, p.y - at.y); at = p; }
    assert.ok(Math.hypot(at.x - to.x, at.y - to.y) < 0.01 && sum <= path.nm + 1e-6 && sum > path.nm * 0.93, `${i}`);
  }
  assert.ok(n > 300);
});

/** 216 tankers on and near the circle, `leftSec` before a jet passes the deck. */
function hawks(leftSec) {
  const course = 240;
  const frameAt = shipOn(course);
  const goal = goalOf(frameAt(NOW + leftSec * 1000), NOW + leftSec * 1000);
  const out = [];
  for (let i = 0; i < 72; i++) for (const by of [-20, 0, 15]) {
    const c = SHAPES.CIRCLE.at(SHAPES.CIRCLE.nm * i / 72);
    const place = moved(moved(START, course, c.aheadNm), course + 90, c.rightNm);
    const from = { ...place, courseDeg: (course - i * 5 + by + 720) % 360 };
    out.push({ from, goal, frameAt, way: hawkWay({ from, goal, now: NOW, frameAt }) });
  }
  return out;
}

test('the hawk: with eight minutes there is a way from everywhere on the circle, and it is there on the second', () => {
  const all = hawks(480);
  const found = all.filter(h => h.way);
  assert.ok(found.length >= 210, `${found.length} of ${all.length}`);
  for (const { from, goal, way } of found) {
    let there = null;
    for (const { at, p } of fly(way, from.courseDeg)) if (at >= goal.at) { there = p; break; }
    const { x, y } = planeAt(goal).toXY(there);
    assert.ok(Math.hypot(x, y) < 0.4 && off(there.courseDeg, goal.courseDeg) < 3, `${Math.hypot(x, y).toFixed(2)} NM, ${there.courseDeg.toFixed(0)}`);
  }
  assert.ok(hawks(300).filter(h => h.way).length < found.length, 'with five minutes from fewer');
});

test('beside the jet: its 2 o\'clock, a mile off; then straight on, and the racetrack', () => {
  const [{ goal, way, frameAt }] = hawks(480).filter(h => h.way);
  const q = fromShip(frameAt(goal.at), goal);
  assert.deepEqual([q.aheadNm, q.rightNm].map(v => Math.round(v * 100) / 100), [0.5, 0.87]);
  assert.equal(way.kind, 'HAWK');
  assert.ok(Math.abs(way.points[way.goal].at - goal.at) < 4000);
  const next = way.points[way.goal + 1];
  assert.ok(Math.abs(fromShip(frameAt(next.at), next).aheadNm - 9.5) < 0.6);
  const tail = way.points.slice(way.goal + 2);
  assert.ok(Math.max(...tail.map(p => fromShip(frameAt(p.at), p).aheadNm)) < 11.7, 'and turns at once');
  assert.ok(tail.length > 12);
  for (const p of tail.slice(6)) assert.ok(distanceTo(SHAPES.RACETRACK, fromShip(frameAt(p.at), p)) < 0.1);
});

test('where it is on a hawk: beside it, and how far to the goal', () => {
  const [{ from, goal, way }] = hawks(480).filter(h => h.way);
  let before = Infinity;
  for (const { at, p } of fly(way, from.courseDeg)) {
    if (at > goal.at - 20_000) break;
    const { offNm, leftNm } = offWay(way, p, at);
    assert.ok(offNm < 0.3 && leftNm < before + 0.05, `${((goal.at - at) / 1000).toFixed(0)} s: ${offNm.toFixed(2)} ${leftNm.toFixed(2)}`);
    before = leftNm;
  }
  assert.ok(before < 2);
});

test('fuel and the time to the deck', () => {
  assert.equal(giveOf(15_170, 90), 6100);
  assert.equal(giveOf(5000, 60), 0);
  assert.equal(giveOf(10_000, -5), 6000);
  assert.deepEqual([4001, 4000].map(isLow), [false, true]);
  const to = (rangeNm, kt = 250) => Math.round(minutesToDeck({ rangeNm, kt, shipKt: 22 }) * 10) / 10;
  assert.deepEqual([to(0), to(5), to(10), to(20), to(20, 90), to(20, 500)], [0, 2.3, 4.7, 7.3, 8.1, 6.8]);
});
