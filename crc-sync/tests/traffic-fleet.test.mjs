// The traffic's aircraft (src/traffic/fleet.js) over the real flight runtime and invented Centers (helpers/centers-kit.mjs):
// they fly, bind, leave, and survive a restart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { centersKit } from './helpers/centers-kit.mjs';

const require = createRequire(import.meta.url);
const { createFleet } = require('../src/traffic/fleet.js');
const { createFleetFile } = require('../src/traffic/fleet-file.js');
const { insideCentersOf } = require('../src/traffic/edge.js');
const { haversineM } = require('../src/geo.js');

const WEST = 'CTR_WEST';
const EAST = 'CTR_EAST';
const NM = 1852;
const nm = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / NM;

/** The runtime kit with a fleet; `options` as centersKit's (`dir`: a restart on the same files). */
function fleetKit(options) {
  const k = centersKit(options);
  const ready = { is: true };
  const fleet = createFleet({ store: k.flight.store, trackStore: k.trackStore, file: createFleetFile({ env: k.env, log: k.log }), clock: k.clock, log: k.log,
    geometry: { ready: () => ready.is, pointOf: k.pointOf, magVarAt: () => 0, convergenceAt: () => 0, altMFor: (levelFt) => levelFt * 0.3048,
      insideCenters: insideCentersOf(k.flight.lookupsFor.areas) } });
  /** A strip at `pos` over `route` and its aircraft. */
  function fly({ callsign = 'TEST1', pos = WEST, route = ['WESTA', 'MIDAA', 'EASTA'], at = { lat: 35, lon: 27 }, hdg = 90 } = {}) {
    const out = k.flight.commands.create({ hat: pos, sessionHats: [pos], callsign, rules: 'IFR', airborne: true, aircraft: { type: 'A320' } });
    assert.equal(out.ok, true, JSON.stringify(out.refusal));
    for (const text of [`C VIA ${route.join(' ')}`, '350']) assert.equal(k.type(pos, out.flightId, text).ok, true, text);
    fleet.add({ id: callsign, flightId: out.flightId, cruiseKt: 480, ...at, levelFt: 35000, hdg, kt: 480, dcsType: 'A_320', paint: 'Clean', fuelKg: 19000 });
    return out.flightId;
  }
  function run(seconds, done = () => false) {
    for (let i = 0; i < seconds; i++) {
      k.t.now += 1000;
      k.t.wall += 1000;
      fleet.tick();
      k.flight.feed.tick();
      if (done()) return true;
    }
    return false;
  }
  return { ...k, fleet, ready, fly, run, at: (callsign) => k.trackStore.get(`sim:${callsign}`),
    file: path.join(k.dir, 'traffic-flights.json') };
}

test('each tick moves every aircraft by the mission time passed, 5 s at most, never backwards', () => {
  const k = fleetKit();
  k.fly();
  k.fly({ callsign: 'TEST2', at: { lat: 36, lon: 27 } });
  k.fleet.tick();
  const moved = (ms) => {
    const before = ['TEST1', 'TEST2'].map(k.at);
    k.t.now += ms;
    k.fleet.tick();
    return before.map((b, i) => nm(b, ['TEST1', 'TEST2'].map(k.at)[i]) / 480 * 3600);
  };
  const seconds = (ms, want) => moved(ms).forEach(s => assert.ok(Math.abs(s - want) < 0.05, `${s} s for ${ms} ms`));
  seconds(1000, 1);
  seconds(3000, 3);
  seconds(60_000, 5);
  seconds(-60_000, 0);
  seconds(1000, 1);
  k.ready.is = false;
  seconds(1000, 0);
  k.ready.is = true;
  seconds(1000, 1);
});

test('a flight binds to its own strip by its code', () => {
  const k = fleetKit();
  const [a, b] = [k.fly(), k.fly({ callsign: 'TEST2', at: { lat: 35.5, lon: 27 } })];
  k.run(2);
  assert.equal(k.record(a).bindings.track, 'sim:TEST1');
  assert.equal(k.record(b).bindings.track, 'sim:TEST2');
  assert.equal(k.at('TEST1').squawk, k.record(a).beacon);
  assert.notEqual(k.record(a).beacon, k.record(b).beacon);
  assert.equal(k.type(WEST, a, 'C VIA MIDAA EASTA').ok, true);
  k.run(2);
  assert.equal(k.record(a).bindings.track, 'sim:TEST1');
});

test('past the outer edge the target goes and the strip ends LEFT_AREA, also under a human', () => {
  const k = fleetKit();
  k.signOn(EAST);
  const id = k.fly({ pos: EAST, route: ['OUTER'], at: { lat: 35, lon: 37.8 } });
  assert.ok(k.run(180, () => k.record(id).life.state === 'ENDED'));
  assert.deepStrictEqual(k.record(id).life, { state: 'ENDED', reason: 'LEFT_AREA' });
  assert.equal(k.at('TEST1'), null);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(k.file, 'utf8')).aircraft, []);
});

test('a new aircraft may start outside: 5 minutes to get in, then it ends', () => {
  const k = fleetKit();
  const comes = k.fly({ at: { lat: 35, lon: 25.8 } });
  const away = k.fly({ callsign: 'TEST2', route: ['OUTER'], at: { lat: 29, lon: 36 }, hdg: 90 });
  assert.equal(k.type(WEST, away, 'H180').ok, true);
  k.run(290);
  assert.equal(k.record(comes).life.state, 'ACTIVE');
  assert.equal(k.record(away).life.state, 'ACTIVE');
  k.run(20);
  assert.equal(k.record(comes).life.state, 'ACTIVE');
  assert.equal(k.record(away).life.reason, 'LEFT_AREA');
});

test('a flight on a forgotten heading ends there too', () => {
  const k = fleetKit();
  const id = k.fly({ at: { lat: 30.3, lon: 27 } });
  assert.equal(k.type(WEST, id, 'R180').ok, true);
  assert.ok(k.run(10 * 60, () => k.record(id).life.state === 'ENDED'));
  assert.equal(k.record(id).life.reason, 'LEFT_AREA');
});

test('a strip that ended takes its aircraft with it: read from the strips each tick, no message needed', () => {
  const k = fleetKit();
  const id = k.fly();
  k.run(2);
  assert.ok(k.at('TEST1'));
  assert.equal(k.flight.commands.end({ hat: WEST, sessionHats: [WEST], subjectId: id }).ok, true);
  k.fleet.tick();
  assert.equal(k.at('TEST1'), null);
});

test('a restart: same places, same strips, no second aircraft', () => {
  const k = fleetKit();
  const id = k.fly();
  k.run(8);
  const before = k.at('TEST1');
  k.fleet.stop();

  const again = fleetKit({ dir: k.dir, now: k.t.now, wall: k.t.wall });
  again.fleet.tick();
  const after = again.at('TEST1');
  assert.ok(nm(before, after) < 0.01);
  again.run(20);
  assert.equal(again.trackStore.getAll().length, 1);
  assert.equal(again.record(id).bindings.track, 'sim:TEST1');
  assert.equal(again.record(id).life.state, 'ACTIVE');
  assert.equal(again.flight.store.items(id).filter(i => i.changes.some(c => c.ref.fact === 'radarId')).length,
    k.flight.store.items(id).filter(i => i.changes.some(c => c.ref.fact === 'radarId')).length, 'never lost on the way');
});

test('past its last fix it flies straight on and leaves at the outer edge', () => {
  const k = fleetKit();
  const id = k.fly({ pos: EAST, route: ['EASTA'], at: { lat: 35, lon: 35.8 } });
  assert.ok(k.run(30 * 60, () => k.record(id).life.state === 'ENDED'));
  assert.equal(k.record(id).life.reason, 'LEFT_AREA');
});

test('a direct to a fix behind turns back once; a restart just after a passed fix does not', () => {
  const k = fleetKit();
  const id = k.fly({ at: { lat: 35, lon: 27.9 } });
  k.run(2 * 60);
  assert.ok(k.at('TEST1').lon > 28.1);
  k.fleet.stop();
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(k.file, 'utf8')).aircraft[0].flown.behind, ['WESTA']);

  const again = fleetKit({ dir: k.dir, now: k.t.now, wall: k.t.wall });
  let lon = 28;
  again.run(60, () => { assert.ok(again.at('TEST1').lon > lon); lon = again.at('TEST1').lon; return false; });

  assert.equal(again.type(WEST, id, 'DCT WESTA').ok, true);
  const WESTA = again.pointOf('WESTA');
  let over = 0; let was = false;
  again.run(15 * 60, () => {
    const is = nm(again.at('TEST1'), WESTA) < 2;
    if (is && !was) over += 1;
    was = is;
    return false;
  });
  assert.equal(over, 1);
  assert.ok(again.at('TEST1').lon > 28.5, 'and on along its route');
});

test('a DCS mission load keeps them; a mission reset clears them', () => {
  const k = fleetKit();
  const id = k.fly();
  k.run(3);
  k.trackStore.clear();
  k.mission.current = null;
  k.ready.is = false;
  k.run(5);
  k.mission.current = { airports: [], waypoints: [] };
  k.ready.is = true;
  k.run(20);
  assert.ok(k.at('TEST1'));
  assert.equal(k.record(id).bindings.track, 'sim:TEST1');

  k.flight.store.resetForMission('m2');
  assert.equal(k.at('TEST1'), null);
  k.run(2);
  assert.equal(k.trackStore.getAll().length, 0);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(k.file, 'utf8')).aircraft, []);
});

test('a file it cannot read stops start-up, naming it', () => {
  const k = fleetKit();
  k.fly();
  const good = JSON.parse(fs.readFileSync(k.file, 'utf8'));
  const [ac] = good.aircraft;
  const { hdg: _hdg, ...noHeading } = ac;
  const flown = (over) => JSON.stringify({ v: 1, aircraft: [{ ...ac, flown: { version: 1, behind: ['WESTA'], fix: false, ...over } }] });
  const onLeg = (over) => JSON.stringify({ v: 1, aircraft: [{ ...ac, approach: { version: 1, end: 'QQQQ/23', start: 'LO', fix: 'QQLOO', leg: 'FINAL', ...over } }] });
  for (const [text, why] of [['{', /unreadable/], ['{"v":2,"aircraft":[]}', /version 1/], [JSON.stringify({ ...good, more: 1 }), /unknown key more/],
    [JSON.stringify({ v: 1, aircraft: [{ ...ac, colour: 'red' }] }), /unknown key aircraft\[\]\.colour/],
    [JSON.stringify({ v: 1, aircraft: [noHeading] }), /aircraft\[0\]: hdg is not a number/],
    [JSON.stringify({ v: 1, aircraft: [{ ...ac, lostS: false }] }), /lostS is not a number or null/], [JSON.stringify({ v: 1, aircraft: [{ ...ac, paint: '' }] }), /paint is not text/],
    [onLeg({ more: 1 }), /unknown key aircraft\[\]\.approach\.more/], [onLeg({ leg: 'BASE' }), /aircraft\[0\]: approach has no runway end or no known leg/],
    [flown({ more: 1 }), /unknown key aircraft\[\]\.flown\.more/], [flown({ behind: 'WESTA' }), /aircraft\[0\]: flown\.behind is not/], [flown({ version: 'one' }), /flown\.version is not/]]) {
    fs.writeFileSync(k.file, text);
    assert.throws(() => fleetKit({ dir: k.dir }), (e) => e.message.includes(k.file) && why.test(e.message), text);
  }
});
