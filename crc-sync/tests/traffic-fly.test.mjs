// How a simulated aircraft flies (src/traffic/fly.js) by what its strip says (src/flight/cleared-path.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { follow } = require('../src/traffic/fly.js');
const { haversineM, projectPos } = require('../src/geo.js');
const { trueOfIndicated, trueOfMach } = require('../src/airspeed.js');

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

test('climbs, slows and turns as an airliner at its level does', () => {
  const facts = { ...lateral('VECTORED', { heading: 355 }), vertical: { values: { alt: 390 } }, speed: { values: { kt: 250, mach: null } } };
  let before = AC;
  const end = fly(AC, facts, 400, (at) => {
    const ftMin = (at.levelFt - before.levelFt) * 60;
    assert.ok(ftMin <= (before.levelFt < 36000 ? 1000 : 700) + 1e-6 && Math.abs(before.kt - at.kt) <= 1 + 1e-9 && angle(at.hdg, before.hdg) <= 1.9, `${ftMin} ${at.hdg}`);
    before = at;
  });
  assert.deepEqual([end.levelFt, end.hdg], [39000, 0]);
  assert.ok(Math.abs(end.kt - trueOfIndicated(250, 39000)) < 1 && end.kt > 450, 'the speed on the strip is indicated');
  const down = fly(AC, { vertical: { values: { alt: 100 } } }, 60);
  assert.ok(Math.abs(35000 - down.levelFt - 1800) < 1);
  assert.equal(AC.levelFt, 35000, 'a new object each time');
  assert.equal(fly({ ...AC, kt: 400 }, lateral('ROUTE'), 60).kt, 450, 'with no speed assigned it goes back to its cruise');
  const told = (values) => fly(AC, { speed: { values: { kt: null, mach: null, ...values } } }, 400).kt;
  assert.ok(Math.abs(told({ mach: 0.8 }) - trueOfMach(0.8, 35000)) < 1);
  assert.ok(Math.abs(told({ kt: 90 }) - trueOfIndicated(200, 35000)) < 1, 'never slower than it can fly');
});

const holdAt = (turns, dir = 'W') => lateral('HOLDING', { hold: { fix: 'BBBBB', dir, legNm: 10, legMin: null, turns, efc: 1, noDelay: false, via: null } });

const NORTHERLY = Object.freeze({ eastKt: 0, northKt: -89 });

test('in wind: a heading is held by the nose, a fix is flown to straight', () => {
  const windy = { ...ENV, windOver: () => NORTHERLY };
  let ac = { ...AC };
  for (let t = 0; t < 120; t++) ac = follow(ac, lateral('VECTORED', { heading: 85 }), windy, 1);
  assert.equal(ac.hdg, 90);
  assert.ok(Math.abs(ac.course - 101.2) < 0.2 && Math.abs(ac.groundKt - 458.7) < 0.5, `${ac.course} ${ac.groundKt}`);
  ac = { ...AC };
  let aside = 0;
  for (let t = 0; t < 300; t++) { ac = follow(ac, lateral('ROUTE'), windy, 1); aside = Math.max(aside, Math.abs(ac.lat - 38) * 60); }
  assert.ok(aside < 0.6 && Math.abs(ac.hdg - 78.6) < 0.5, `${aside} NM aside on ${ac.hdg}`);
  ac = { ...AC, lon: 31.5 };
  let farthest = 0;
  for (let t = 0; t < 3600; t++) { ac = follow(ac, holdAt('R'), windy, 1); if (t > 300) farthest = Math.max(farthest, nmTo(ac, POINTS.BBBBB)); }
  assert.ok(farthest < 20, `a hold in the wind: ${farthest}`);
});

test('a fix inside its turn is not circled: it flies on until the turn leads there', () => {
  const [lat, lon] = projectPos(38, 30, 0, 4 * 1852);
  const beside = { pointOf: () => ({ lat, lon }), magVarAt: () => 0 };
  let ac = { ...AC };
  for (let t = 0; t < 420 && !ac.flown?.behind.length; t++) ac = follow(ac, lateral('ROUTE', { route: ['BESID'] }), beside, 1);
  assert.deepEqual(ac.flown.behind, ['BESID']);
});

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

const crossing = (fix, alt, mode = 'AT') => ({ fix, alt, mode });
/** The route with an altitude and crossings. */
const cleared = (alt, crossings, over = lateral('ROUTE')) => ({ ...over, vertical: { values: { alt, lo: null, hi: null, crossings } } });
/** Its levels as it is nearest to each fix. */
function levelsOver(facts, seconds = 1500, ac = AC) {
  const near = {};
  const end = fly(ac, facts, seconds, (at) => { for (const [name, p] of Object.entries(POINTS)) { const nm = nmTo(at, p); if (nm < (near[name]?.nm ?? 3)) near[name] = { nm, levelFt: at.levelFt }; } });
  return { end, over: (name) => near[name]?.levelFt };
}

test('crosses a fix at its altitude, then goes to the assigned one (4-5-7 c)', () => {
  const { over, end } = levelsOver(cleared(350, [crossing('BBBBB', 240)]));
  assert.ok(Math.abs(over('BBBBB') - 24000) <= 200, `${over('BBBBB')}`);
  assert.equal(end.levelFt, 35000);
  const down = levelsOver(cleared(100, [crossing('AAAAA', 300, 'AT_OR_ABOVE'), crossing('BBBBB', 200, 'AT_OR_BELOW')]));
  assert.ok(down.over('AAAAA') >= 29900 && down.over('BBBBB') <= 20100, `${down.over('AAAAA')} ${down.over('BBBBB')}`);
  assert.equal(down.end.levelFt, 10000);
});

test('a steep crossing is made steeper than usual, no more than it can', () => {
  let before = AC; let most = 0;
  const near = { ...AC, lon: 31.1 }; // 42 NM to BBBBB, 5.6 minutes
  fly(near, cleared(350, [crossing('BBBBB', 210)], lateral('ROUTE', { route: ['BBBBB', 'CCCCC'] })), 300, (at, t) => { if (t) most = Math.max(most, before.levelFt - at.levelFt); before = at; });
  assert.ok(most * 60 > 2400 && most * 60 <= 3001, `${most * 60} ft/min`);
});

test('a crossing at a fix off the route, behind, or while on a heading changes nothing; taken back it climbs at once', () => {
  const level = (facts, ac = AC) => fly(ac, facts, 200).levelFt;
  assert.equal(level(cleared(350, [crossing('OFFFF', 240)])), 35000);
  const past = fly(AC, lateral('ROUTE'), 500);
  assert.equal(level(cleared(350, [crossing('AAAAA', 240)]), past), 35000);
  assert.equal(level(cleared(350, [crossing('BBBBB', 240)], lateral('VECTORED', { heading: 85 }))), 35000);
  const low = fly(AC, cleared(350, [crossing('BBBBB', 240)]), 200);
  assert.ok(low.levelFt < 30000);
  assert.ok(fly(low, cleared(350, []), 10).levelFt > low.levelFt);
});
