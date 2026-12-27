// What DCS is told to sail through: the carrier, an escort in station, one on her way, a course by hand (design §5a, ADR 0224).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { NOW, MIN, DECK_DEG, CHART, plan, ship, windowOf, degBetween, nmBetween, bearingDeg, poseAt } from './ship-route-kit.mjs';

const require = createRequire(import.meta.url);
const { pointsOnRoute, AHEAD_SEC } = require('../src/ship/ship-points.js');
const { escortWays } = require('../src/ship/escort-way.js');
const { handRoute, edgeMinOf } = require('../src/ship/hand-route.js');
const { stationAt } = require('../src/ship/stations.js');
const { projectPos } = require('../src/geo.js');

const R = plan({ windows: [windowOf('W1', 'LAUNCH', 30, 15), windowOf('W2', 'RECOVERY', 50, 20)] });
const LEG = R.legs[0];
const at = (route, t) => { const p = poseAt(route, t); return { lat: p.lat, lon: p.lon, headingDeg: p.courseDeg, kt: p.kt }; };
const moved = (p, deg, nm) => { const [lat, lon] = projectPos(p.lat, p.lon, deg, nm * 1852); return { ...p, lat, lon }; };
const courses = (from, points) => points.map((p, i) => bearingDeg((points[i - 1] ?? from).lat, (points[i - 1] ?? from).lon, p.lat, p.lon));

test('on time she is told her planned speed, behind more, ahead less, never under 4 or over 30', () => {
  const now = LEG.steadyAt + MIN;
  const me = at(R, now);
  const first = (p) => pointsOnRoute({ route: R, now, ship: p })[0].kt;
  assert.ok(Math.abs(first(me) - LEG.kt) < 0.3, `${first(me)} for ${LEG.kt}`);
  assert.ok(Math.abs(first(moved(me, LEG.courseDeg + 180, 0.1)) - LEG.kt - 4) < 0.5);
  assert.ok(Math.abs(first(moved(me, LEG.courseDeg, 0.1)) - LEG.kt + 4) < 0.5);
  assert.ok(Math.abs(first(moved(me, LEG.courseDeg + 90, 0.3)) - LEG.kt) < 0.5, 'beside the track is not behind');
  assert.equal(first(moved(me, LEG.courseDeg + 180, 3)), 30);
  assert.equal(first(moved(me, LEG.courseDeg, 3)), 4);
});

test('with the deck open to the last second everything lies straight ahead, to where the leg must end', () => {
  for (const now of [LEG.steadyAt, LEG.closeAt - 5 * MIN, LEG.closeAt - 1000]) {
    const me = at(R, now);
    const points = pointsOnRoute({ route: R, now, ship: me });
    for (const c of courses(me, points)) assert.ok(degBetween(c, LEG.courseDeg) < 0.5, `${c}`);
    const nm = nmBetween(me, points.at(-1));
    assert.ok(nm <= LEG.kt * Math.max(LEG.mustTurnAt - now, AHEAD_SEC.at(-1) * 1000) / 3_600_000 + 0.05, `${nm}`);
    for (const station of [{ bearingDeg: 147, nm: 6, from: 'AXIS' }, { bearingDeg: 165, nm: 0.55, from: 'HEADING' }]) {
      const beside = stationAt(R, station, now);
      const hers = pointsOnRoute({ route: R, now, ship: beside, station });
      for (const c of courses(beside, hers)) assert.ok(degBetween(c, LEG.courseDeg) < 0.5, `${c}`);
    }
  }
});

test('with the deck closed the tail follows the track for two hours, with few points', () => {
  const now = LEG.closeAt + MIN;
  const points = pointsOnRoute({ route: R, now, ship: at(R, now) });
  assert.ok(points.length > AHEAD_SEC.length + 2 && points.length < 60, `${points.length}`);
  const track = [];
  for (let t = now; t < now + 125 * MIN; t += 5000) track.push(poseAt(R, t));
  for (const p of points) assert.ok(Math.min(...track.map(q => nmBetween(p, q))) < 0.05);
  assert.ok(nmBetween(points.at(-1), poseAt(R, now + 120 * MIN)) < 12);
  assert.ok(points.every(p => p.kt >= 4 && p.kt <= 30));
});

test('a route that has run out says nothing', () => {
  const now = R.segments.at(-1).toAt - 100_000;
  assert.equal(pointsOnRoute({ route: R, now, ship: at(R, now - MIN) }), null);
  assert.deepEqual(escortWays({ escorts: { A: at(R, now) }, stations: { A: { bearingDeg: 90, nm: 3, from: 'AXIS' } }, route: R, now, deckDeg: DECK_DEG }), {});
});

const STATIONS = { G: { bearingDeg: 165, nm: 0.55, from: 'HEADING' }, A: { bearingDeg: 271, nm: 4.7, from: 'AXIS' }, B: { bearingDeg: 147, nm: 6, from: 'AXIS' }, C: { bearingDeg: 214, nm: 6, from: 'AXIS' },
  D: { bearingDeg: 16, nm: 6.3, from: 'AXIS' }, E: { bearingDeg: 345, nm: 6.2, from: 'AXIS' }, F: { bearingDeg: 38, nm: 6.4, from: 'AXIS' }, H: { bearingDeg: 325, nm: 5.9, from: 'AXIS' }, I: { bearingDeg: 180, nm: 5, from: 'AXIS' } };
const inStation = (now) => Object.fromEntries(Object.entries(STATIONS).map(([id, s]) => { const p = stationAt(R, s, now); return [id, { lat: p.lat, lon: p.lon, headingDeg: p.courseDeg, kt: p.kt }]; }));

test('escorts: in station with it, off station to it, and across the approach only when the deck is closed', () => {
  const open = LEG.steadyAt + MIN;
  const escorts = inStation(open);
  escorts.B = moved(escorts.B, LEG.courseDeg + 90, 1.5);
  escorts.C = { ...stationAt(R, STATIONS.B, open), headingDeg: LEG.courseDeg, kt: LEG.kt }; // must go across to 214
  delete escorts.B;
  const ways = escortWays({ escorts, stations: STATIONS, route: R, now: open, deckDeg: DECK_DEG });
  assert.equal(ways.B, undefined);
  assert.deepEqual([ways.A.isWaiting, ways.A.minutes], [false, 0]);
  assert.equal(ways.C.isWaiting, true);
  for (const c of courses(escorts.C, ways.C.points)) assert.ok(degBetween(c, LEG.courseDeg) < 1, `${c}`);
  const closed = LEG.closeAt + MIN;
  const later = inStation(closed);
  later.C = moved(later.C, 0, 2);
  const way = escortWays({ escorts: later, stations: STATIONS, route: R, now: closed, deckDeg: DECK_DEG }).C;
  assert.ok(way.offNm > 1.9 && way.minutes > 5 && !way.isWaiting);
  const t = closed + 200_000;
  assert.ok(nmBetween(way.points[7], stationAt(R, STATIONS.C, t, closed)) < 1.8, 'nearer after three minutes');
});

test('an order given in the last seconds of an open deck turns no escort on her way either', () => {
  const now = LEG.closeAt - 1000;
  const escorts = inStation(now);
  escorts.A = moved(escorts.A, LEG.courseDeg + 180, 1);
  for (const c of courses(escorts.A, escortWays({ escorts, stations: STATIONS, route: R, now, deckDeg: DECK_DEG }).A.points)) assert.ok(degBetween(c, LEG.courseDeg) < 12, `${c}`);
});

test('nine escorts all off station are worked out quickly', () => {
  const now = LEG.closeAt + MIN;
  const escorts = Object.fromEntries(Object.entries(inStation(now)).map(([id, p], i) => [id, moved(p, i * 40, 1.2)]));
  const ask = () => escortWays({ escorts, stations: STATIONS, route: R, now, deckDeg: DECK_DEG });
  for (let i = 0; i < 5; i++) ask();
  const from = process.hrtime.bigint();
  for (let i = 0; i < 5; i++) ask();
  const ms = Number(process.hrtime.bigint() - from) / 5e6;
  assert.ok(ms < 60, `${ms} ms`);
});

test('by hand: the short way round, then straight on; the escorts stay laid out as they were', () => {
  for (const [from, to, kind] of [[90, 120, 'R'], [350, 20, 'R'], [20, 350, 'L'], [90, 269, 'R']]) {
    const route = handRoute({ now: NOW, ship: ship({ headingDeg: from }), order: { courseDeg: to, kt: 12 }, axisDeg: 245 });
    assert.deepEqual(route.segments.map(s => s.kind), [kind, 'S']);
    assert.ok(degBetween(poseAt(route, NOW + 15 * MIN).courseDeg, to) < 1e-6);
    const points = pointsOnRoute({ route, now: NOW, ship: ship() });
    assert.ok(points.every(p => p.kt > 10 && p.kt < 13));
    assert.equal(stationAt(route, { bearingDeg: 0, nm: 2, from: 'AXIS' }, NOW + MIN).kt > 5, true);
  }
  assert.equal(handRoute({ now: NOW, ship: ship(), order: { courseDeg: 90, kt: 12 }, axisDeg: null }).segments.length, 1);
  const east = edgeMinOf(CHART, ship(), 90, 12);
  assert.ok(east > 5 && east < 240 && edgeMinOf(CHART, ship(), 90, 24) < east, `${east}`);
  assert.equal(edgeMinOf(null, ship(), 90, 12), null);
});
