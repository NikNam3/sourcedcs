// How a simulated aircraft flies (src/traffic/fly.js) by what its strip says (src/flight/cleared-path.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { follow } = require('../src/traffic/fly.js');
const { haversineM, projectPos } = require('../src/geo.js');

const POINTS = { AAAAA: { lat: 38, lon: 31 }, BBBBB: { lat: 38, lon: 32 }, CCCCC: { lat: 38.8, lon: 32.6 }, OFFFF: { lat: 37, lon: 31.5 } };
const pointOf = (name) => POINTS[name] ?? null;
const ENV = { pointOf, magVarAt: () => 5 };
const nmTo = (ac, p) => haversineM(ac.lat, ac.lon, p.lat, p.lon) / 1852;
const AC = Object.freeze({ id: 1, flightId: 'f1', cruiseKt: 450, lat: 38, lon: 30, levelFt: 35000, hdg: 90, kt: 450, flown: null });
/** `version` 2 is another clearance than 1. */
const lateral = (state, values = {}, version = 1) => ({ lateral: { version, state, values: { route: ['AAAAA', 'BBBBB', 'CCCCC'], fix: null, heading: null, hold: null, ...values } } });
const angle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** `ac` after `seconds` of doing what `facts` says; `each` sees it every second. */
function fly(ac, facts, seconds, each = () => {}) {
  let at = ac;
  for (let t = 0; t < seconds; t++) { at = follow(at, facts, ENV, 1); each(at, t); }
  return at;
}

/** The fixes it came within 2 NM of, in order. */
function visited(ac, facts, seconds) {
  const seen = [];
  fly(ac, facts, seconds, (at) => { for (const [name, p] of Object.entries(POINTS)) if (nmTo(at, p) < 2 && seen.at(-1) !== name) seen.push(name); });
  return seen;
}

test('flies its route in order, and direct when told direct', () => {
  assert.deepEqual(visited(AC, lateral('ROUTE'), 1500), ['AAAAA', 'BBBBB', 'CCCCC']);
  assert.deepEqual(visited(AC, lateral('DIRECT', { fix: 'OFFFF' }), 2000), ['OFFFF', 'BBBBB', 'CCCCC']);
});

test('an assigned heading is magnetic', () => {
  assert.equal(fly(AC, lateral('VECTORED', { heading: 40 }), 60).hdg, 45);
});

test('climbs and slows no faster than 2000 ft/min and 4 kt/s, turns 3 deg/s', () => {
  const facts = { ...lateral('VECTORED', { heading: 355 }), vertical: { values: { alt: 390 } }, speed: { values: { kt: 300 } } };
  let before = AC;
  const end = fly(AC, facts, 180, (at) => {
    assert.ok(at.levelFt - before.levelFt <= 2000 / 60 + 1e-6 && before.kt - at.kt <= 4 + 1e-9 && angle(at.hdg, before.hdg) <= 3 + 1e-9);
    before = at;
  });
  assert.deepEqual([end.levelFt, end.kt, end.hdg], [39000, 300, 0]);
  assert.equal(AC.levelFt, 35000, 'a new object each time');
  assert.equal(fly({ ...AC, kt: 300 }, lateral('ROUTE'), 60).kt, 450, 'with no speed assigned it goes back to its cruise');
});

const holdAt = (turns, dir = 'W') => lateral('HOLDING', { hold: { fix: 'BBBBB', dir, legNm: 10, legMin: null, turns, efc: 1, noDelay: false, via: null } });

test('holds at the fix: after 30 minutes it is still within 15 NM of it', () => {
  for (const turns of ['R', 'L']) {
    let farthest = 0; let north = 0; let south = 0; let over = 0; let away = true;
    fly({ ...AC, lon: 31.5 }, holdAt(turns), 1800, (at, t) => {
      const nm = nmTo(at, POINTS.BBBBB);
      if (nm < 1.5 && away) { over += 1; away = false; } else if (nm > 5) away = true;
      if (t < 300) return;
      farthest = Math.max(farthest, nm);
      north = Math.max(north, at.lat - 38); south = Math.max(south, 38 - at.lat);
    });
    assert.ok(farthest <= 15 && farthest > 8, `${turns}: ${farthest}`);
    assert.ok(over >= 5, `${turns}: over the fix ${over} times`);
    // Inbound eastbound, on the west side: right turns hold it south of the inbound course, left turns north of it
    if (turns === 'R') assert.ok(south > 3 * north, `right turns: ${south} ${north}`);
    else assert.ok(north > 3 * south, `left turns: ${north} ${south}`);
  }
});

test('a hold is joined from any side, and one without a side is flown too', () => {
  for (const from of [0, 90, 180, 270]) {
    for (const dir of ['W', 'NE', null]) {
      const [lat, lon] = projectPos(38, 32, from, 30 * 1852);
      let farthest = 0;
      fly({ ...AC, lat, lon, hdg: (from + 180) % 360 }, holdAt('R', dir), 1800, (at, t) => { if (t > 600) farthest = Math.max(farthest, nmTo(at, POINTS.BBBBB)); });
      assert.ok(farthest <= 15, `${from} ${dir}: ${farthest}`);
    }
  }
});

test('leaves the hold when cleared onward', () => {
  const holding = fly({ ...AC, lon: 31.5 }, holdAt('R'), 700);
  assert.equal(visited(holding, lateral('ROUTE', { route: ['BBBBB', 'CCCCC'] }, 2), 900).at(-1), 'CCCCC');
});

test('a route of one fix: over it and straight on, never back', () => {
  const only = lateral('ROUTE', { route: ['AAAAA'] });
  let lon = AC.lon;
  const end = fly(AC, only, 1500, (at) => { assert.ok(at.lon > lon, `back at ${at.lon}`); lon = at.lon; });
  assert.ok(end.lon > 32.5 && angle(end.hdg, 90) < 3, `${end.lon} on ${end.hdg}`);
  assert.deepEqual(visited(AC, only, 1500).filter(n => n === 'AAAAA'), ['AAAAA']);
});

test('a new clearance to a fix behind turns back to it once, then the route goes on', () => {
  const past = fly(AC, lateral('ROUTE'), 500);
  assert.ok(past.lon > 31.1, `${past.lon}`);
  const direct = lateral('ROUTE', { instruction: { kind: 'direct', fix: 'AAAAA' } }, 2);
  assert.deepEqual(visited(past, direct, 1500), ['AAAAA', 'BBBBB', 'CCCCC']);
});

test('resuming its own navigation after a heading never turns back to a fix it was vectored past', () => {
  const south = fly({ ...AC, lon: 30.8 }, lateral('VECTORED', { heading: 105 }), 200); // magnetic, 110 true: past AAAAA, never over it
  assert.ok(south.lon > 31.2 && south.lat < 37.9, `${south.lat} ${south.lon}`);
  assert.deepEqual(visited(south, lateral('ROUTE', {}, 2), 900), ['BBBBB', 'CCCCC']);
});

test('no way onward: keeps its heading', () => {
  assert.equal(fly({ ...AC, hdg: 77 }, lateral('ROUTE', { route: [] }), 60).hdg, 77);
  assert.equal(fly({ ...AC, hdg: 77 }, lateral('VECTORED', { heading: 'RH' }), 60).hdg, 77);
  assert.equal(fly({ ...AC, hdg: 77 }, null, 60).hdg, 77);
});

test('a 900 NM leg ends within 1 NM of the fix', () => {
  const [lat, lon] = projectPos(38, 20, 80, 900 * 1852);
  const far = { lat, lon };
  let ac = { ...AC, lat: 38, lon: 20, hdg: 80 };
  let nearest = Infinity;
  for (let t = 0; t < 7600; t++) {
    ac = follow(ac, lateral('ROUTE', { route: ['FARRR'] }), { pointOf: () => far, magVarAt: () => 0 }, 1);
    nearest = Math.min(nearest, nmTo(ac, far));
  }
  assert.ok(nearest < 1, `${nearest}`);
});
