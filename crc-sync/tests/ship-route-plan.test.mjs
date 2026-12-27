// The planner: windows in, a route out (docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md §5; ADR 0228). The judge in
// ship-route-kit.mjs measures every route with the outline and the coast, not with the planner's chart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { NOW, MIN, AREA, CHART, SEA, DECK_DEG, plan, faultsOf, windowOf, wind, ship, inMin, degBetween, nmBetween, poseAt, createSeaChart } from './ship-route-kit.mjs';

const require = createRequire(import.meta.url);
const { insideOutline } = require('../src/airspace/geometry/containment.js');
const { projectPos } = require('../src/geo.js');
const { carryOn } = require('../src/ship/route-reads.js');

const EVENTS = [windowOf('W1', 'LAUNCH', 30, 15), windowOf('W2', 'RECOVERY', 50, 20), windowOf('W3', 'LAUNCH', 120, 15), windowOf('W4', 'RECOVERY', 140, 20)];

test('two events of 1+30: on time, a launch and its recovery on one leg, back upwind between them', () => {
  const r = plan({ windows: EVENTS });
  assert.deepEqual(faultsOf(r), []);
  assert.deepEqual(r.legs.map(l => l.windows), [['W1', 'W2'], ['W3', 'W4']]);
  for (const w of EVENTS) {
    assert.equal(inMin(r.windows[w.id].startAt), inMin(w.startAt));
    assert.equal(inMin(r.windows[w.id].endAt), inMin(w.startAt) + w.minutes);
    assert.deepEqual([r.windows[w.id].lateMin, r.windows[w.id].cutMin], [0, 0]);
  }
  const [first, second] = r.legs;
  assert.equal(inMin(first.steadyAt), 30);
  assert.ok(Math.abs(first.alongKt - 27) < 0.1 && Math.abs(degBetween(first.courseDeg, first.finalDeg) - DECK_DEG) < 1e-6);
  assert.ok(nmBetween(first.start, second.start) < 10, 'the second leg starts near where the first did');
  assert.equal(r.trouble, null);
});

test('many winds and air plans: always in her sea, on course before the deck opens and until it closes', () => {
  let seed = 11;
  const between = (a, b) => { seed = seed * 16807 % 2147483647; return a + (b - a) * seed / 2147483647; };
  for (let i = 0; i < 36; i++) {
    const windows = [];
    let at = between(5, 60);
    for (let n = 1; n <= 4; n++) {
      const minutes = Math.round(between(10, 45));
      windows.push(windowOf(`W${n}`, ['LAUNCH', 'RECOVERY', 'BOTH'][n % 3], at, minutes));
      at += minutes + between(5, 70);
    }
    const q = { windows, wind: wind(i * 10, between(0, 28), i % 3 === 0 ? between(0, 14) : 0), ship: ship({ lat: between(34.9, 35.2), lon: between(34.6, 35), headingDeg: between(0, 360) }) };
    const r = plan(q);
    assert.deepEqual(faultsOf(r), [], JSON.stringify(q));
    for (const leg of r.legs) {
      const stern = leg.lands ? 39 : 0;
      for (const at of [leg.startAt, leg.closeAt - 1]) {
        const p = poseAt(r, at);
        const isFree = (deg, nm) => { const [lat, lon] = projectPos(p.lat, p.lon, deg, nm * 1852); return AREA.outlines.some(o => insideOutline(o, [lat, lon])) && SEA.coastNm(lat, lon) !== 0; };
        // a cell of the chart is 1 NM and its rays stand 5 degrees apart: so much off is allowed here
        for (let nm = 2; nm <= 13; nm += 1) assert.ok(isFree(leg.courseDeg, nm), 'the bow is not clear');
        for (let nm = 2; nm <= stern - 2; nm += 2) assert.ok(isFree(leg.finalDeg + 180, nm), 'the stack is not clear');
      }
    }
    for (const w of windows) assert.ok(r.windows[w.id].startAt >= w.startAt - 1 && r.windows[w.id].lateMin >= 0);
  }
});

test('a window she cannot make is LATE with the minutes, and keeps its length', () => {
  const r = plan({ windows: [windowOf('W1', 'RECOVERY', 0, 20)] });
  const w = r.windows.W1;
  assert.ok(w.lateMin >= 5 && w.lateMin <= 21, `${w.lateMin}`);
  assert.ok(Math.abs(inMin(w.startAt) - w.lateMin) <= 1);
  assert.equal(inMin(w.endAt - (w.startAt - NOW)), 20);
  assert.deepEqual(faultsOf(r), []);
});

test('a window too long for her sea is cut, and says by how much', () => {
  const pond = { outlines: [{ source: 'CIRCLE', centre: { lat: 35.0, lon: 34.95 }, radiusNm: 24, cut: null }], holes: [], southLat: null, middle: { lat: 35.0, lon: 34.95 } };
  const r = plan({ chart: createSeaChart({ area: pond, coastNm: SEA.coastNm }), windows: [windowOf('W1', 'LAUNCH', 60, 120)], wind: wind(90, 0) });
  assert.ok(r.windows.W1.cutMin > 0, JSON.stringify(r.windows.W1));
  assert.equal(inMin(r.windows.W1.endAt) - inMin(r.windows.W1.startAt) + r.windows.W1.cutMin, 120);
  assert.deepEqual(faultsOf(r, { area: pond }), []);
});

test('a wind that no course makes right gives no deck and says so', () => {
  const r = plan({ windows: [windowOf('W1', 'LAUNCH', 60, 15)], wind: wind(90, 0), minWindKt: 30 });
  assert.deepEqual(r.windows.W1, { reason: 'NO_COURSE' });
  assert.ok(r.segments.length, 'she laps all the same');
});

test('nothing known is no route: she keeps the one she has', () => {
  for (const q of [{ wind: null }, { ship: null }, { chart: null }]) assert.equal(plan(q), null);
  assert.equal(createSeaChart({ area: AREA, coastNm: () => null }), null, 'an unknown coast is no sea');
});

test('nothing to do: laps in the middle, for five hours', () => {
  const r = plan({});
  assert.deepEqual(faultsOf(r), []);
  assert.ok(r.segments.at(-1).toAt - NOW >= 300 * MIN);
  for (let m = 60; m < 300; m += 5) assert.ok(nmBetween(poseAt(r, NOW + m * MIN), CHART.middle) < 7);
  assert.ok(degBetween(r.readyDeg, 270) < 1);
});

test('a window hours ahead: laps first', () => {
  const r = plan({ windows: [windowOf('W1', 'BOTH', 300, 30)] });
  assert.deepEqual(faultsOf(r), []);
  assert.ok(nmBetween(poseAt(r, NOW + 100 * MIN), CHART.middle) < 7);
  assert.equal(r.windows.W1.lateMin, 0);
});

const at = (r, min) => { const p = poseAt(r, NOW + min * MIN); return ship({ lat: p.lat, lon: p.lon, headingDeg: p.courseDeg, kt: p.kt }); };
const replan = (r, min, q) => plan({ now: NOW + min * MIN, ship: at(r, min), ...carryOn(r, NOW + min * MIN), ...q });

test('planned again on the way or on her leg, the plan stays', () => {
  const r = plan({ windows: EVENTS });
  for (const min of [12, 27, 33, 55]) {
    const windows = EVENTS.map(w => (w.startAt < NOW + min * MIN ? { ...w, state: 'OPEN', openedAt: w.startAt } : w)).filter(w => w.startAt + w.minutes * MIN > NOW + min * MIN);
    const again = replan(r, min, { windows });
    assert.deepEqual(faultsOf(again), [], `at ${min}`);
    for (const w of windows) assert.equal(again.windows[w.id].lateMin, 0, `${w.id} at ${min}`);
    assert.ok(degBetween(again.legs[0].courseDeg, r.legs[0].courseDeg) < 6);
    assert.equal(inMin(again.legs[0].closeAt), 70, `at ${min}`);
  }
});

test('twenty minutes before a recovery the course is fixed; before that it may change', () => {
  const windows = [windowOf('W1', 'RECOVERY', 40, 20)];
  const r = plan({ windows });
  const locked = replan(r, 25, { windows, wind: wind(270, 12) });
  assert.equal(locked.legs[0].courseDeg, r.legs[0].courseDeg);
  assert.ok(nmBetween(locked.legs[0].start, r.legs[0].start) < 0.1);
  const free = replan(r, 10, { windows, wind: wind(335, 12) });
  assert.notEqual(free.legs[0].courseDeg, r.legs[0].courseDeg);
  const moved = replan(r, 25, { windows: [windowOf('W1', 'RECOVERY', 60, 20)], wind: wind(335, 12) });
  assert.notEqual(moved.legs[0].courseDeg, r.legs[0].courseDeg, 'moved to later than that it is free again');
});

test('a running window that BRIDGE makes longer: she stays on while the leg fits', () => {
  const windows = [windowOf('W1', 'LAUNCH', 30, 15)];
  const r = plan({ windows });
  const longer = replan(r, 40, { windows: [{ ...windows[0], state: 'OPEN', openedAt: windows[0].startAt, minutes: 30 }] });
  assert.equal(inMin(longer.legs[0].closeAt), 60);
  assert.equal(longer.windows.W1.cutMin, 0);
  assert.ok(longer.legs[0].mustTurnAt > longer.legs[0].closeAt);
  assert.deepEqual(faultsOf(longer), []);
});

test('a jet on its way down holds her on course, two minutes at a time', () => {
  const windows = [windowOf('W1', 'RECOVERY', 30, 20)];
  const r = plan({ windows });
  const closing = [{ ...windows[0], state: 'CLOSING', openedAt: windows[0].startAt }];
  const held = replan(r, 49.5, { windows: closing, isHeld: true });
  assert.equal(inMin(held.legs[0].closeAt), 51.5);
  assert.equal(held.trouble, null);
  // without a window too: a jet that lands directly
  const direct = plan({ isHeld: true });
  assert.equal(direct.segments[0].kind, 'S');
  assert.ok(direct.segments[0].isDeckLeg && inMin(direct.segments[0].toAt) === 2);
});

test('held and near the edge: BRIDGE is told, she does not turn', () => {
  let south = ship({ headingDeg: 180, kt: 25 });
  while (CHART.isSea(CHART.plane.toXY({ ...south, lat: south.lat - 0.05 }))) south = { ...south, lat: south.lat - 0.05 };
  const r = plan({ ship: south, isHeld: true });
  assert.equal(r.trouble.reason, 'EDGE');
  assert.ok(r.trouble.edgeMin < 10);
  assert.equal(r.segments[0].kind, 'S');
});

test('outside her sea she comes back in', () => {
  const r = plan({ ship: ship({ lat: 34.3, lon: 34.4, headingDeg: 200 }), windows: [windowOf('W1', 'LAUNCH', 100, 15)] });
  assert.ok(CHART.isSea(CHART.plane.toXY(r.legs[0].start)));
  assert.ok(faultsOf(r).filter(f => !f.endsWith('outside her sea')).length === 0);
});

const NORTH_OF_CYPRUS = { lat: 35.8276, lon: 32.6865, headingDeg: 84, kt: 15 }; // where the mission had her (prod, 2026-12-27)
/** Everywhere she goes in the plan is open water. */
function isOnWater(r) {
  for (let at = r.plannedAt, p; (p = poseAt(r, at)); at += 2 * MIN) assert.ok(SEA.coastNm(p.lat, p.lon) > 2, `${inMin(at)}: ${p.lat.toFixed(2)} ${p.lon.toFixed(2)}`);
}

test('outside her sea with land on the straight way: she goes in where open water leads', () => {
  for (const windows of [[], [windowOf('W1', 'LAUNCH', 100, 15)]]) {
    const r = plan({ ship: ship(NORTH_OF_CYPRUS), windows });
    isOnWater(r);
    assert.ok(CHART.isSea(CHART.plane.toXY(poseAt(r, NOW + 300 * MIN))));
  }
});

test('outside her sea and no way in by water: she circles where she is, on a track, and is not left to the coast', () => {
  const area = { ...AREA, outlines: [{ source: 'CIRCLE', centre: { lat: 34.1, lon: 33.9 }, radiusNm: 18, cut: null }], southLat: null, middle: { lat: 34.1, lon: 33.9 } };
  const r = plan({ chart: createSeaChart({ area, coastNm: SEA.coastNm }), ship: ship({ ...NORTH_OF_CYPRUS, lon: 33.2 }) });
  assert.equal(r.trouble, null, 'trouble takes her off the track (steering/helm.js)');
  isOnWater(r);
  assert.ok(nmBetween(poseAt(r, NOW + 300 * MIN), { lat: 35.8276, lon: 33.2 }) < 5);
});

test('no room at all: she keeps course and speed and says so', () => {
  const small = { outlines: [{ source: 'CIRCLE', centre: { lat: 35.04, lon: 34.82 }, radiusNm: 2, cut: null }], holes: [], southLat: null, middle: { lat: 35.04, lon: 34.82 } };
  const chart = createSeaChart({ area: small, coastNm: SEA.coastNm });
  const r = plan({ chart, ship: ship({ lat: 35.04, lon: 34.82, headingDeg: 40, kt: 12 }), windows: [windowOf('W1', 'LAUNCH', 60, 15)] });
  assert.deepEqual(r.windows.W1, { reason: 'NO_WAY' });
  assert.equal(r.trouble.reason, 'NO_WAY');
  assert.deepEqual([r.segments[0].kind, r.segments[0].kt, r.segments[0].from.courseDeg], ['S', 12, 40]);
});

test('two ships in two areas have nothing in common', () => {
  const west = { outlines: [{ source: 'CIRCLE', centre: { lat: 34, lon: 31 }, radiusNm: 60, cut: null }], holes: [], southLat: null, middle: { lat: 34, lon: 31 } };
  const chart = createSeaChart({ area: west, coastNm: SEA.coastNm });
  const other = plan({ chart, ship: ship({ lat: 34, lon: 31 }), windows: [windowOf('W1', 'LAUNCH', 40, 15)], deckDeg: 0 });
  assert.deepEqual(faultsOf(other, { area: west }), []);
  assert.equal(other.legs[0].finalDeg, other.legs[0].courseDeg);
});

test('the route is plain data: it survives being written down', () => {
  const r = plan({ windows: EVENTS });
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
});
