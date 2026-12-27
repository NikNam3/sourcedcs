// The way over Incirlik's taxiways, how far an aircraft may go on it, and where it parks (docs/adr/0221).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const fs = require('node:fs');
const { createDirectory } = require('../src/facility/directory.js');
const { loadNetworks, problemOf } = require('../src/ground/network.js');
const { routeOver, isWay } = require('../src/ground/route.js');
const { howFar } = require('../src/ground/how-far.js');
const { freeSpot } = require('../src/ground/spots.js');
const { wordFor } = require('../src/ground/word.js');
const geometry = require('../src/ground/geometry.js');
const { base } = require('../src/flight/facts/surface-values.js');

const directory = createDirectory([{ config: JSON.parse(fs.readFileSync(new URL('../config/efsp-facility-incirlik.json', import.meta.url), 'utf8')) }]);
const F16 = { lengthM: 15, spanM: 10 };
const C17 = { lengthM: 53, spanM: 52 };
const net = loadNetworks({ directory }).of('LTAG');
const spot = (id) => net.spots.find(s => s.id === id);
const from = (id) => ({ ...spot(id), hdg: null });
const to05 = (via = null, id = 6) => routeOver(net, { from: from(id), to: { runwayEnd: 'LTAG/05' }, via });

test('every field with a file: from every parking place there is a way to every runway end and back, and it holds short', () => {
  const config = new URL('../config/', import.meta.url);
  const read = (name) => JSON.parse(fs.readFileSync(new URL(name, config), 'utf8'));
  const all = loadNetworks({ directory: createDirectory(fs.readdirSync(config).filter(f => /^efsp-facility-.*\.json$/.test(f)).map(f => ({ config: read(f) }))) });
  assert.deepEqual([...all.fields()].sort(), fs.readdirSync(new URL('ground/', config)).map(f => f.replace('.json', '')).sort(), 'a file no facility names');
  for (const n of all.fields().map(f => all.of(f))) for (const { end } of n.runways.flatMap(r => r.ends)) for (const s of n.spots) {
    const r = routeOver(n, { from: { ...s, hdg: null }, to: { runwayEnd: end } });
    assert.ok(r, `${s.name} to ${end}`);
    assert.ok(r.toRunway && r.holds.at(-1).toM === null && r.holds.at(-1).atM < r.lengthM, `${s.name} to ${end}: no hold`);
    const { points } = r;
    const m = geometry.lengths(points);
    const clear = geometry.pointAt(points, r.holds.at(-1).atM - 20);
    const hdg = geometry.bearing(points[m.findIndex(v => v >= r.holds.at(-1).atM)], clear);
    assert.ok(routeOver(n, { from: { ...clear, hdg }, to: { spot: s.id } }), `${end} to ${s.name}`);
  }
});

test('over the taxiways it was given, in their order; no such way is null', () => {
  assert.deepEqual(to05(['C', 'S', 'A']).via, ['C', 'S', 'A']);
  assert.ok(to05(['N', 'A']).via.join(' ').includes('N'));
  assert.equal(to05(['ZZ']), null);
  assert.equal(isWay(net, from(6), ['C', 'S', 'A']), true);
  assert.equal(isWay(net, from(6), ['ZZ']), false);
  assert.equal(isWay(net, from(6), ['S', 'E']), true, 'the last one leads onto the runway');
});

test('taxiways that lead nowhere near the runway or the parking place it is to go to are no way', () => {
  for (const [via, is] of [[['A'], true], [['A', 'N', 'C'], true], [['S'], false], [['N'], false], [['A', 'N'], false]]) {
    assert.equal(isWay(net, from(5), via), true, 'in that order');
    assert.equal(isWay(net, from(5), via, { runwayEnd: 'LTAG/05' }), is, via.join(' '));
  }
  assert.equal(isWay(net, from(5), ['S'], { spot: 6 }), routeOver(net, { from: from(5), to: { spot: 6 }, via: ['S'] }) !== null);
});

test('back along the runway: across it, up the other side, in farther down, round at the end', () => {
  const r = to05(['A', 'N', 'C']);
  assert.equal(r.via.slice(-3).join(' '), 'A N C');
  assert.equal(r.holds.length, 2);
  assert.notEqual(r.holds[0].toM, null, 'crossed on A');
  assert.equal(r.holds[1].toM, null, 'entered on C');
  const runway = net.runways.find(w => w.ends.some(e => e.end === 'LTAG/05'));
  const back = r.points.map(p => geometry.onRunwayLine(runway, p)).slice(-30);
  assert.ok(back.every(p => p.across < runway.widthM / 2), 'it stays on the runway');
  const [before, last] = r.points.slice(-2);
  const [near, far] = runway.ends[0].end === 'LTAG/05' ? [runway.a, runway.b] : [runway.b, runway.a];
  assert.ok(geometry.turnBetween(geometry.bearing(before, last), geometry.bearing(near, far)) < 5, 'lined up for takeoff');
});

test('straight over a runway, though the map draws the two halves of the taxiway to a point beside them', () => {
  const r = to05(['A', 'N', 'C']);
  const runway = net.runways.find(w => w.ends.some(e => e.end === 'LTAG/05'));
  const [{ atM, toM }] = r.holds;
  const at = geometry.lengths(r.points);
  const over = r.points.filter((p, i) => at[i] >= atM && at[i] <= toM).map(p => geometry.onRunwayLine(runway, p).along);
  assert.ok(Math.max(...over) - Math.min(...over) < 6, `${Math.min(...over)} to ${Math.max(...over)}`);
});

const free = { isToTaxi: true, isHeld: false, mayCross: () => false, mayEnter: false, mayTakeOff: false };
const me = (alongM, kt = 0) => ({ alongM, kt, noseM: 7.5 });

test('the hold line, the runway, the takeoff', () => {
  const r = to05(['C', 'S', 'A']);
  const line = r.holds.at(-1).atM;
  const short = howFar(r, me(0), free, []);
  assert.deepEqual([short.why, short.tower, Math.round(line - short.stopM)], ['RUNWAY', 'TAXI', 10]);
  assert.deepEqual(short.shortOf, ['LTAG/05', 'LTAG/23']);
  const goes = { ...free, mayEnter: true, mayTakeOff: true };
  assert.deepEqual(howFar(r, me(0), goes, []), { stopM: null, tower: 'TAXI', why: null, shortOf: null }, 'others land until it is at the runway');
  const waits = howFar(r, me(line - 9.5), { ...free, mayEnter: true }, []);
  assert.deepEqual([waits.why, waits.tower, waits.stopM], ['LINED_UP', 'GO', r.lengthM]);
  assert.deepEqual(howFar(r, me(line - 9.5), { ...free, mayEnter: true, mayTakeOff: true }, []), { stopM: null, tower: 'GO', why: null, shortOf: null });
});

test('a runway across its way: short of it, across it when cleared, and on over it when it is on it', () => {
  const r = net.spots.map(s => routeOver(net, { from: from(6), to: { spot: s.id } })).find(w => w.holds.length > 0);
  const over = r.holds[0];
  assert.notEqual(over.toM, null);
  assert.equal(howFar(r, me(0), free, []).why, 'RUNWAY');
  assert.equal(howFar(r, me(0), { ...free, mayCross: () => true }, []).stopM, r.lengthM);
  assert.equal(howFar(r, me(over.atM + 20), free, []).stopM, r.lengthM);
});

test('told to hold position it stops where it can; so does one without a word', () => {
  const r = to05();
  const { stopM, why } = howFar(r, me(300, 15), { ...free, isHeld: true }, []);
  assert.equal(why, 'WORD');
  assert.ok(stopM > 330 && stopM < 340, String(stopM));
  assert.equal(howFar(r, me(0), { ...free, isToTaxi: false }, []).stopM, 0);
});

test('behind another on its way; not for one beside it; of two that meet the nearer goes', () => {
  const r = to05();
  const straight = r.points.findIndex((q, i) => i > 0 && geometry.distance(r.points[i - 1], q) > 150);
  const p = geometry.pointAt(r.points, geometry.lengths(r.points)[straight] - 5);
  const turn = (geometry.bearing(r.points[straight - 1], r.points[straight]) + 90) * Math.PI / 180;
  const beside = { x: p.x + 80 * Math.sin(turn), y: p.y + 80 * Math.cos(turn) };
  const at = howFar(r, me(0), free, []).stopM;
  const other = (over) => ({ x: p.x, y: p.y, noseM: 7.5, isFirst: true, ahead: [], ...over });
  const { atM } = geometry.alongLine(r.points, p);
  const { stopM, why } = howFar(r, me(atM - 200), free, [other()]);
  assert.equal(why, 'TRAFFIC');
  assert.ok(Math.abs(atM - 45 - stopM) < 1);
  assert.equal(howFar(r, me(atM - 200), free, [other(beside)]).stopM, at);
  const side = { ...beside, ahead: [{ x: p.x, y: p.y }] };
  assert.equal(howFar(r, me(atM - 200), free, [other(side)]).why, 'TRAFFIC', 'it is 80 m from there');
  assert.equal(howFar(r, me(atM - 40), free, [other(side)]).why, 'RUNWAY', 'and now farther than this one');
});

test('one that landed stops clear of the runway', () => {
  const exit = net.nodes.find((n, i) => net.edges[i].some(e => e.name === 'A') && Math.abs(geometry.onRunwayLine(net.runways[0], n).across) < 60);
  const r = routeOver(net, { from: { ...exit, hdg: null }, to: { spot: 6 } });
  assert.ok(r.clearM > 20 && r.clearM < 200, String(r.clearM));
  assert.equal(to05().clearM, 0);
});

test('a parking place with no metre to spare is none: DCS moves a C-130 (41 m) from one of 40 m', () => {
  const c130 = freeSpot(net, { lengthM: 30, spanM: 41 }, { places: [], kept: [] });
  assert.ok(c130.widthM >= 41, `${c130.name} is ${c130.widthM} m wide`);
});

test('a parking place: the smallest that fits, nobody there, nobody on the way to it, a way to it', () => {
  assert.equal(freeSpot(net, null, { places: [], kept: [] }), null);
  const small = freeSpot(net, F16, { places: [], kept: [] });
  assert.equal(small.widthM, 15);
  assert.ok(freeSpot(net, C17, { places: [], kept: [] }).widthM >= 52);
  assert.notEqual(freeSpot(net, F16, { places: [small], kept: [] }).id, small.id);
  assert.notEqual(freeSpot(net, F16, { places: [], kept: [small.id] }).id, small.id);
  assert.equal(freeSpot(net, F16, { places: [], kept: [], metersTo: () => null }), null);
});

const FACTS = (state, over = {}, clearance = 'CLEARED') => ({ surface: { state, values: base(over) }, clearance: { state: clearance } });
const alone = { isIn: false, groundHuman: false, towerHuman: false, isFree: () => true, departureEnd: 'LTAG/05' };
const staffed = { ...alone, groundHuman: true, towerHuman: true };

test('its strip is its word where a human works; with nobody there it goes when the runway is free', () => {
  assert.equal(wordFor(FACTS('PARKED'), staffed).isToTaxi, false);
  const told = wordFor(FACTS('TAXIING', { taxiRoute: ['C', 'S'], holdShort: ['LTAG/23'], crossing: ['LTAG/05'] }), staffed);
  assert.deepEqual([told.isToTaxi, told.end, told.via, told.mayEnter, told.mayCross(['LTAG/05', 'LTAG/23'])], [true, 'LTAG/23', ['C', 'S'], false, true]);
  assert.equal(wordFor(FACTS('LUAW', { runwayEnd: 'LTAG/05' }), staffed).mayEnter, true);
  assert.equal(wordFor(FACTS('CLEARED_FOR_TAKEOFF', { runwayEnd: 'LTAG/05', before: 'LUAW' }), staffed).mayTakeOff, true);
  assert.deepEqual([wordFor(FACTS('PARKED'), alone).isToTaxi, wordFor(FACTS('PARKED'), alone).mayTakeOff], [true, true]);
  assert.equal(wordFor(FACTS('PARKED'), { ...alone, isFree: () => false }).mayTakeOff, false);
  assert.equal(wordFor(FACTS('PARKED', {}, 'NONE'), alone).isToTaxi, false, 'no clearance');
});

test('one that landed: to its parking place, by itself or when told', () => {
  assert.equal(wordFor(null, { ...staffed, isIn: true }).isToTaxi, true);
  assert.equal(wordFor(FACTS('LANDED', { runwayEnd: 'LTAG/05' }), { ...staffed, isIn: true }).isToTaxi, false);
  assert.equal(wordFor(FACTS('LANDED', { runwayEnd: 'LTAG/05' }), { ...alone, isIn: true }).isToTaxi, true);
  assert.equal(wordFor(FACTS('TAXIING', { taxiRoute: ['C'], afterLanding: true }), { ...staffed, isIn: true }).end, null);
});

test('a broken file says what is wrong', () => {
  assert.match(problemOf({ field: 'XXXX' }, 'LTAG'), /not the file/);
  assert.match(problemOf({ field: 'LTAG', source: 'x', nodes: [[1, 2]], ways: [{ name: 'A', at: [0, 5] }], spots: [] }, 'LTAG'), /ways\[0\]/);
});

test('nobody parks in a last chance row, and from no place that is given does the way begin past the hold line', () => {
  const row = net.spots.filter(s => s.isLastChance).map(s => s.name);
  assert.equal(row.length, 14);
  assert.ok(row.includes('114') && row.includes('69'));
  const spot = net.spots.find(s => s.name === '114');
  assert.equal(freeSpot({ spots: [spot] }, { lengthM: 15, spanM: 10 }, { places: [], kept: [] }), null);
  assert.ok(freeSpot({ spots: [{ ...spot, isLastChance: false }] }, { lengthM: 15, spanM: 10 }, { places: [], kept: [] }));
  for (const s of net.spots.filter(x => !x.isShelter && !x.isLastChance)) for (const runwayEnd of ['LTAG/05', 'LTAG/23']) {
    const way = routeOver(net, { from: { ...s, hdg: null }, to: { runwayEnd } });
    assert.ok(!way || way.holds.at(-1).atM > 30, `${s.name} to ${runwayEnd}`);
  }
});

test('a parking place: none in a shelter or a hangar, though nothing else is free', () => {
  const only = (over) => ({ spots: [{ id: 1, name: '1', x: 0, y: 0, widthM: 15, lengthM: 21, isShelter: false, ...over }] });
  assert.equal(freeSpot(only({}), F16, { places: [], kept: [] }).id, 1);
  assert.equal(freeSpot(only({ isShelter: true }), F16, { places: [], kept: [] }), null);
  assert.ok(net.spots.find(s => s.id === 39).isShelter, 'an F-16 ran into the wall of that one');
});

test('a parking place: a static aircraft takes it, a small thing only where the wings would touch it', () => {
  const at = (x, spanM) => [{ x, y: 0, spanM }];
  const one = { spots: [{ id: 1, name: '1', x: 0, y: 0, widthM: 61, lengthM: 61, isShelter: false }] };
  assert.equal(freeSpot(one, C17, { places: at(41, 52), kept: [] }), null, 'wing to wing');
  assert.equal(freeSpot(one, C17, { places: at(56, 52), kept: [] }).id, 1);
  assert.equal(freeSpot(one, C17, { places: [], things: at(20, 3), kept: [] }), null);
  assert.equal(freeSpot(one, F16, { places: [], things: at(9, 1), kept: [] }).id, 1);
});

test('out of its parking place it rolls straight ahead first and gets onto the line in one wide turn, never to the side (Incirlik 25, 2026-12-27)', () => {
  const s = net.spots.find(x => x.name === '25');
  const nose = 21;
  for (const runwayEnd of ['LTAG/05', 'LTAG/23']) {
    const { points } = routeOver(net, { from: { ...s, hdg: null, nose }, to: { runwayEnd } });
    const dir = (m) => geometry.bearing(geometry.pointAt(points, m), geometry.pointAt(points, m + 3));
    assert.ok(geometry.turnBetween(nose, dir(0)) < 5, `starts ${dir(0)}`);
    for (let m = 0; m < 60; m += 2) assert.ok(geometry.turnBetween(dir(m), dir(m + 6)) < 43, `at ${m} m: a turn of less than 8 m radius`);
  }
});
