// Fighters wait for the runway in the last chance (docs/adr/0221; human, 2026-12-27).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createDirectory } = require('../src/facility/directory.js');
const { loadNetworks, problemOf } = require('../src/ground/network.js');
const { routeOverSlot, routeInOverSlot, freeSlot } = require('../src/ground/last-chance.js');
const { routeOver } = require('../src/ground/route.js');
const { howFar } = require('../src/ground/how-far.js');
const { createMover } = require('../src/ground/mover.js');
const geometry = require('../src/ground/geometry.js');
const file = require('../config/ground/LTAG.json');

const net = loadNetworks({ directory: createDirectory([{ config: require('../config/efsp-facility-incirlik.json') }]) }).of('LTAG');
const named = (name) => net.spots.find(s => s.name === name);
const over = (runwayEnd, slot, from = '100') => routeOverSlot(net, { from: { ...named(from), hdg: null }, runwayEnd, slot: named(slot).id });
const WORD = { isToTaxi: true, isHeld: false, mayCross: () => true, mayEnter: false, mayTakeOff: false };

test('from every stand of a fighter there is a way over every slot: it waits in it, its nose in the takeoff direction', () => {
  for (const pad of net.pads) {
    const r = net.runways.find(x => x.ends.some(e => e.end === pad.runwayEnd));
    const course = pad.runwayEnd === r.ends[0].end ? geometry.bearing(r.a, r.b) : geometry.bearing(r.b, r.a);
    for (const s of net.spots.filter(x => !x.isShelter && !x.isLastChance && x.widthM < 30)) for (const slot of pad.slots) {
      const way = routeOverSlot(net, { from: { ...s, hdg: null }, runwayEnd: pad.runwayEnd, slot: slot.id });
      assert.ok(way, `${s.name} over ${slot.name}`);
      const at = geometry.pointAt(way.points, way.slotM);
      assert.ok(geometry.distance(at, slot) < pad.aheadM + 2, `${s.name} over ${slot.name}`);
      assert.ok(geometry.turnBetween(geometry.bearing(at, geometry.pointAt(way.points, way.slotM + 5)), course) < 8, `${s.name} in ${slot.name}: its nose`);
      assert.ok(way.slotM + 7 < way.holds.at(-1).atM && way.toRunway, 'clear of the runway');
    }
  }
});

test('the first goes next to the one kept free, the next beside it, and a full row has none', () => {
  const free = (kept, places = [], isReached = () => true) => freeSlot(net, 'LTAG/05', { kept, places, isReached });
  assert.equal(free([]), named('115').id);
  assert.equal(free([named('115').id]), named('116').id);
  assert.equal(free([], [named('115')]), named('116').id, 'somebody stands there');
  assert.equal(free([], [], (id) => id !== named('115').id), named('116').id, 'no way there');
  assert.equal(free(net.pads[0].slots.map(s => s.id)), null);
  assert.equal(freeSlot(net, 'LTAG/23', { kept: [], places: [], isReached: () => true }), named('68').id);
});

test('it waits in its slot, not at the hold line; cleared onto the runway it goes on', () => {
  const way = over('LTAG/05', '116');
  const at = (alongM, word = {}) => howFar(way, { alongM, kt: 0, noseM: 7.5 }, { ...WORD, ...word }, []);
  assert.equal(at(way.slotM - 100).stopM, way.slotM);
  assert.deepEqual([at(way.slotM).why, at(way.slotM).shortOf], ['RUNWAY', ['LTAG/05', 'LTAG/23']], 'its strip says it holds short');
  assert.equal(at(way.slotM, { mayEnter: true }).stopM, way.lengthM);
  assert.equal(at(way.slotM, { mayEnter: true, mayTakeOff: true }).stopM, null);
  assert.ok(at(way.slotM + 20).stopM > way.slotM + 20, 'on its way out and held again: the hold line');
});

test('one that waits in its slot is not in the way of its neighbour, who was cleared first; its own way stays when the taxi route leaves its strip', () => {
  const orders = new Map();
  const hook = { drive: (id, o) => orders.set(id, o), of: () => null, forget() {}, missionLoaded() {} };
  const mover = createMover({ networks: { of: () => net }, hook, wallClock: { now: () => 0 }, log: { warn() {} } });
  const word = (slot, w = {}) => ({ ...WORD, end: 'LTAG/05', via: null, spot: null, slot: { id: named(slot).id, runwayEnd: 'LTAG/05' }, ...w });
  const near = named('100');
  const plane = (id, p, hdg) => ({ id, objectId: id === 'a' ? 1 : 2, lat: p.lat, lon: p.lon, hdg, kt: 0, noseM: 7.5 });
  const course = 53;
  const via = ['A'];
  for (const [id, slot] of [['a', '115'], ['b', '116']]) mover.move(plane(id, near, null), 'LTAG', word(slot, { via }), []);
  const key = orders.get(2).way.key;
  const other = (id, p) => ({ id, lat: p.lat, lon: p.lon, noseM: 10 });
  mover.move(plane('a', named('115'), course), 'LTAG', word('115', { via }), [other('b', named('116'))]);
  const b = mover.move(plane('b', named('116'), course), 'LTAG', word('116', { mayEnter: true, mayTakeOff: true }), [other('a', named('115'))]);
  assert.equal(b.why, null);
  assert.equal(orders.get(2).stopM, null);
  assert.equal(orders.get(2).way.key, key);
  assert.equal(mover.isPastSlot('b'), false);
});

/** Off the runway at the row's end, on the taxiway beside the place kept free, `m` before it. */
function comingOff(pad, m) {
  const r = net.runways.find(x => x.ends.some(e => e.end === pad.runwayEnd));
  const course = pad.runwayEnd === r.ends[0].end ? geometry.bearing(r.a, r.b) : geometry.bearing(r.b, r.a);
  const ahead = { x: Math.sin(course * Math.PI / 180), y: Math.cos(course * Math.PI / 180) };
  const p = { x: pad.through.x + ahead.x * pad.joinM - pad.u.x * m, y: pad.through.y + ahead.y * pad.joinM - pad.u.y * m };
  return { ...p, hdg: geometry.bearing({ x: 0, y: 0 }, pad.u) };
}

test('one that landed goes through the place kept free and along the lane into its slot, then to its stand, over no runway before that', () => {
  for (const pad of net.pads) for (const m of [20, 40]) for (const s of net.spots.filter(x => !x.isShelter && !x.isLastChance && x.widthM < 30)) for (const slot of pad.slots) {
    const way = routeInOverSlot(net, { from: comingOff(pad, m), runwayEnd: pad.runwayEnd, slot: slot.id, spot: s.id });
    assert.ok(way, `${pad.runwayEnd} ${slot.name} to ${s.name}`);
    assert.ok(way.slotM < 330, `${slot.name}: ${way.slotM}`);
    assert.ok(geometry.alongLine(way.points, pad.through).offM < 3 && !way.toRunway);
    assert.ok(geometry.distance(geometry.pointAt(way.points, way.slotM), slot) < pad.aheadM + 2, slot.name);
    assert.ok(geometry.distance(way.points.at(-1), s) < 1);
  }
});

test('the first that landed goes to the far end of the row, and stays until it is made safe', () => {
  const [pad] = net.pads;
  assert.equal(freeSlot(net, pad.runwayEnd, { kept: [], places: [], isReached: () => true, isIn: true }), named('120').id);
  const way = routeInOverSlot(net, { from: comingOff(pad, 20), runwayEnd: pad.runwayEnd, slot: named('120').id, spot: named('100').id });
  const at = (alongM, isSafe) => howFar(way, { alongM, kt: 0, noseM: 7.5 }, { ...WORD, isSafe }, []);
  assert.deepEqual([at(0, false).stopM, at(0, false).why], [way.slotM, 'SLOT']);
  assert.notEqual(at(way.slotM, true).stopM, way.slotM);
});

test('DCS has too few points for the way over the slot: the normal one, to the hold line', () => {
  let last; const warned = [];
  const hook = { drive: (_id, o) => { last = o; }, of: () => (last ? { key: last.way.key, why: last.way.points.length === over('LTAG/05', '116').points.length ? 'NO_ROOM' : null, isSet: false } : null), forget() {}, missionLoaded() {} };
  const mover = createMover({ networks: { of: () => net }, hook, wallClock: { now: () => 0 }, log: { warn: (text) => warned.push(text) } });
  const near = named('100');
  const look = () => mover.move({ id: 'a', objectId: 1, lat: near.lat, lon: near.lon, hdg: null, kt: 0, noseM: 7.5 }, 'LTAG', { ...WORD, end: 'LTAG/05', via: null, spot: null, slot: { id: named('116').id, runwayEnd: 'LTAG/05' } }, []);
  look(); look(); look();
  assert.equal(warned.length, 1);
  assert.equal(last.way.points.length, routeOver(net, { from: { ...near, hdg: null }, to: { runwayEnd: 'LTAG/05' } }).points.length);
});

test('a row the file gets wrong is refused', () => {
  const [row] = file.lastChance;
  assert.equal(problemOf(file, 'LTAG'), null);
  for (const bad of [{ ...row, laneM: -1 }, { ...row, spots: [1, 2] }, { ...row, runwayEnd: undefined }]) assert.match(problemOf({ ...file, lastChance: [bad] }, 'LTAG'), /lastChance/);
});
