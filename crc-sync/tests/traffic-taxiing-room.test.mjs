// How far out the next landing aircraft must be before one goes onto the runway by itself (docs/adr/0221): more when it taxis back along it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fs = require('node:fs');
const { createDirectory } = require('../src/facility/directory.js');
const { loadNetworks } = require('../src/ground/network.js');
const { createMover } = require('../src/ground/mover.js');
const { createTaxiing } = require('../src/traffic/taxiing.js');
const { base } = require('../src/flight/facts/surface-values.js');

const directory = createDirectory([{ config: JSON.parse(fs.readFileSync(new URL('../config/efsp-facility-incirlik.json', import.meta.url), 'utf8')) }]);
const networks = loadNetworks({ directory });
const spot = networks.of('LTAG').spots.find(s => s.id === 5);

/** The miles asked for before it goes onto the runway, on its way over `via`. */
function roomFor(via) {
  const asked = [];
  const wallClock = { now: () => 0 };
  const log = { warn: assert.fail };
  const hook = { isUp: () => true, mission: () => 1, drive() {}, forget() {}, of: () => null };
  const runway = { onTheGround: () => [], isFree: (_end, _own, nm) => { asked.push(nm); return false; } };
  const dcs = { order: (_id, _what, _lua, done) => { done(true, { id: 7 }); return true; } };
  const taxiing = createTaxiing({ networks, parking: { isRight: () => true, staticsAt: () => [], takenAt: () => [], refuses() {} }, hook, mover: createMover({ networks, hook, wallClock, log }), dcs, runway, directory, whoWorks: () => 'NOBODY',
    world: () => ({ flights: {}, places: {} }), sizeOf: () => ({ lengthM: 15, spanM: 10 }), takeoffEnds: { refused: () => [], refuses() {}, clear() {} }, wallClock, log });
  const ac = { id: 'f1', dcsType: 'F-16C_50', lat: spot.lat, lon: spot.lon, hdg: 0, groundKt: 0, ground: { field: 'LTAG', spot: 5, isIn: false } };
  const facts = { clearance: { state: 'CLEARED' }, surface: { state: 'TAXIING', values: base({ taxiRoute: via, holdShort: ['LTAG/05'] }) } };
  for (let i = 0; i < 4; i += 1) taxiing.look(ac, facts);
  return asked.at(-1);
}

test('to the end of the runway: 8 NM', () => assert.equal(roomFor(null), 8));

test('back along the runway first: the time that takes is added', () => {
  const nm = roomFor(['A', 'N', 'C']);
  assert.ok(nm > 11 && nm < 15, String(nm));
});

/** Aircraft of ours at LTAG with nobody on: what each may do, and who is taken away. `at` where one stands, by its id. */
function fieldKit(standing = []) {
  const t = { now: 0, isPlayerNear: false, orders: new Map() };
  const wallClock = { now: () => t.now };
  const log = { warn() {} };
  const hook = { isUp: () => true, mission: () => 1, drive: (id, order) => t.orders.set(id, order), forget() {}, of: () => null, missionLoaded() {} };
  const all = new Map();
  const runway = { isFree: () => true, isPlayerWithin: () => t.isPlayerNear,
    onTheGround: (_f, except) => [...[...all.values()].map(a => ({ trackId: `sim:${a.id}`, lat: a.lat, lon: a.lon, groundSpeedKt: 0 })), ...standing].filter(x => x.trackId !== except) };
  const dcs = { order: (id, _what, _lua, done) => { done(true, { id: Number(id.slice(1)) }); return true; } };
  const taxiing = createTaxiing({ networks, parking: { isRight: () => true, staticsAt: () => [], takenAt: () => [], refuses() {} }, hook, mover: createMover({ networks, hook, wallClock, log }), dcs, runway, directory, whoWorks: () => t.who ?? 'NOBODY',
    world: () => ({ flights: {}, places: {} }), sizeOf: () => ({ lengthM: 15, spanM: 10 }), isFighter: () => t.isFighter === true, takeoffEnds: { refused: () => [], refuses() {}, clear() {} }, wallClock, log });
  const facts = { clearance: { state: 'CLEARED' }, surface: { state: 'TAXIING', values: base({ holdShort: ['LTAG/05'] }) } };
  const put = (id, pos, ground) => all.set(id, { id, dcsType: 'F-16C_50', lat: pos.lat, lon: pos.lon, hdg: ground.hdg ?? null, groundKt: 0, ground: { field: 'LTAG', spot: 5, isIn: false, ...ground } });
  const look = (id) => taxiing.look(all.get(id), all.get(id).ground.isIn ? { ...facts, surface: { state: 'TAXIING', values: base({ taxiRoute: null }) } } : facts);
  return { t, taxiing, put, look, all };
}

test('nobody at the tower: one goes onto the runway at a time', () => {
  const k = fieldKit();
  const net = networks.of('LTAG');
  const way = (from) => require('../src/ground/route.js').routeOver(net, { from: { ...from, hdg: null }, to: { runwayEnd: 'LTAG/05' } });
  const { points, holds } = way(spot);
  const { pointAt, toLatLon } = require('../src/ground/geometry.js');
  const near = pointAt(points, holds.at(-1).atM - 12);
  const at = toLatLon ? toLatLon(net.origin, near) : near;
  k.put('f1', at, { hdg: null });
  k.put('f2', spot, {});
  k.look('f1');
  k.look('f1');
  assert.equal(k.t.orders.get(1).tower, 'GO', JSON.stringify(k.t.orders.get(1)));
  k.look('f2');
  k.look('f2');
  assert.notEqual(k.t.orders.get(2).stopM, null, 'short of the runway while the other goes onto it');
  k.taxiing.letGo('f1');
  k.all.delete('f1');
  k.look('f2');
  assert.equal(k.t.orders.get(2).stopM, null);
});

test('two nose to nose with nobody at ground control: after a minute the one that taxis in is taken away, unless a player sees it', () => {
  const k = fieldKit();
  const net = networks.of('LTAG');
  const { routeOver } = require('../src/ground/route.js');
  const { pointAt, toLatLon, lengths } = require('../src/ground/geometry.js');
  const out = routeOver(net, { from: { ...spot, hdg: null }, to: { runwayEnd: 'LTAG/05' } });
  const middle = lengths(out.points).at(-1) / 2;
  const [a, b] = [middle, middle + 55].map(m => toLatLon(net.origin, pointAt(out.points, m)));
  k.put('f1', spot, {});
  k.look('f1'); k.look('f1');
  k.all.get('f1').lat = a.lat; k.all.get('f1').lon = a.lon;
  k.put('f2', b, { isIn: true, spot: 5 });
  const both = (s) => { let seen; for (let i = 0; i < s; i += 1) { k.t.now += 1000; seen = [k.look('f1'), k.look('f2')]; } return seen.map(x => x?.isStuck); };
  assert.deepEqual(both(50), [false, false]);
  k.t.isPlayerNear = true;
  assert.deepEqual(both(30), [false, false]);
  k.t.isPlayerNear = false;
  assert.deepEqual(both(1), [false, true]);
  k.t.who = 'HUMAN';
  assert.deepEqual(both(90), [false, false], 'a controller sends one another way');
});

test('no way past an aircraft that stands in it', () => {
  const mover = createMover({ networks, hook: { forget() {} }, wallClock: { now: () => 0 }, log: { warn() {} } });
  const from = { ...spot, hdg: null };
  const to = { runwayEnd: 'LTAG/05' };
  const { points } = require('../src/ground/route.js').routeOver(networks.of('LTAG'), { from, to });
  const { pointAt } = require('../src/ground/geometry.js');
  assert.ok(mover.metersTo('LTAG', from, to, [{ x: points[0].x + 3000, y: points[0].y + 3000 }]) > 0);
  assert.equal(mover.metersTo('LTAG', from, to, [pointAt(points, 100)]), null);
});

test('no way whose wings would touch what stands beside it', () => {
  const mover = createMover({ networks, hook: { forget() {} }, wallClock: { now: () => 0 }, log: { warn() {} } });
  const from = { ...spot, hdg: null };
  const to = { runwayEnd: 'LTAG/05' };
  const { points } = require('../src/ground/route.js').routeOver(networks.of('LTAG'), { from, to });
  const { pointAt } = require('../src/ground/geometry.js');
  const [p, q] = [pointAt(points, 300), pointAt(points, 301)];
  const at = (m) => ({ x: p.x - (q.y - p.y) * m, y: p.y + (q.x - p.x) * m, spanM: 41 });
  const nearest = (m) => Math.min(...points.slice(1).map((_, i) => require('../src/ground/geometry.js').alongLine(points.slice(i, i + 2), at(m)).offM));
  const m = [35, -35].find(x => nearest(x) > 34);
  assert.ok(m, 'one side is free');
  assert.ok(mover.metersTo('LTAG', from, to, [], { spanM: 10, beside: [at(m)] }) > 0, 'a fighter fits past it');
  assert.equal(mover.metersTo('LTAG', from, to, [], { spanM: 52, beside: [at(m)] }), null, 'a C-17 does not');
});

test('one that has not moved for twenty minutes is taken away: not while a player sees it or somebody works the field, and not one that is there', () => {
  const k = fieldKit();
  k.put('f1', spot, {});
  const after = (minutes) => { let seen; for (let i = 0; i < minutes * 6; i += 1) { k.t.now += 10_000; seen = k.look('f1'); } return seen.isStuck; };
  k.look('f1'); k.look('f1');
  assert.equal(after(19), false);
  k.all.get('f1').lat += 0.0002;
  assert.equal(after(19), false, 'it moved');
  k.t.isPlayerNear = true;
  assert.equal(after(5), false);
  k.t.isPlayerNear = false;
  assert.equal(after(1), true);
  k.t.who = 'HUMAN';
  assert.equal(after(60), false);
  const home = fieldKit();
  const out = require('../src/ground/route.js').routeOver(networks.of('LTAG'), { from: { ...spot, hdg: null }, to: { runwayEnd: 'LTAG/05' } });
  const { pointAt, toLatLon } = require('../src/ground/geometry.js');
  home.put('f2', toLatLon(networks.of('LTAG').origin, pointAt(out.points, 400)), { isIn: true, spot: 5 });
  home.look('f2'); home.look('f2');
  const short = (m, groundKt = 0) => { Object.assign(home.all.get('f2'), toLatLon(networks.of('LTAG').origin, pointAt(out.points, m)), { groundKt }); return home.look('f2').isThere; };
  assert.equal(short(25), false, 'too far from it');
  assert.equal(short(6, 4), false, 'it still rolls');
  assert.equal(short(6), true, 'DCS stopped it 6 m short');
  Object.assign(home.all.get('f2'), { lat: spot.lat, lon: spot.lon });
  let seen; for (let i = 0; i < 200; i += 1) { home.t.now += 10_000; seen = home.look('f2'); }
  assert.deepEqual([seen.isThere, seen.isStuck], [true, false]);
});

test('fighters wait in the last chance side by side; the slot is free again once one is gone', () => {
  const k = fieldKit();
  Object.assign(k.t, { isFighter: true, who: 'HUMAN' });
  const net = networks.of('LTAG');
  const slots = net.pads.find(p => p.runwayEnd === 'LTAG/05').slots;
  const stands = net.spots.filter(s => !s.isShelter && !s.isLastChance && s.widthM < 30);
  const { pointAt, distance } = require('../src/ground/geometry.js');
  const { localM } = require('../src/flight-runtime/nav.js');
  const waitsAt = (id, n) => { k.look(id); k.look(id); const { way, stopM } = k.t.orders.get(n);
    return slots.findIndex(s => distance(s, pointAt(way.points.map(([lat, lon]) => localM(net.origin, { lat, lon })), stopM)) < 3); };
  k.put('f1', stands[0], { spot: stands[0].id });
  assert.equal(waitsAt('f1', 1), 0);
  k.put('f2', stands[4], { spot: stands[4].id });
  assert.equal(waitsAt('f2', 2), 1);
  k.taxiing.letGo('f1');
  k.all.delete('f1');
  k.put('f3', stands[0], { spot: stands[0].id });
  assert.equal(waitsAt('f3', 3), 0);
});

test('a fighter that landed stands two minutes in the last chance, then taxis on; its slot is free again', () => {
  const k = fieldKit();
  Object.assign(k.t, { isFighter: true });
  const net = networks.of('LTAG');
  const { toLatLon } = require('../src/ground/geometry.js');
  const pad = net.pads.find(p => p.runwayEnd === 'LTAG/05');
  const off = toLatLon(net.origin, { x: pad.through.x - pad.u.x * 30 + 34, y: pad.through.y - pad.u.y * 30 + 25 });
  const hdg = (Math.atan2(pad.u.x, pad.u.y) * 180 / Math.PI + 360) % 360;
  k.put('f1', off, { hdg, isIn: true });
  k.all.get('f1').step = { name: 'TAXIING_IN', end: 'LTAG/23' };
  const look = () => { k.look('f1'); k.look('f1'); return k.t.orders.get(1).stopM; };
  const slotM = look();
  assert.notEqual(slotM, null);
  const slot = pad.slots.at(-1);
  Object.assign(k.all.get('f1'), toLatLon(net.origin, slot));
  k.t.now += 60_000;
  assert.equal(look(), slotM);
  k.t.now += 119_000;
  assert.equal(look(), slotM);
  k.t.now += 2_000;
  assert.notEqual(look(), slotM);
});
