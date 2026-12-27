// The once-a-second tick that ties ship aircraft and flights (src/flight-runtime/world-feed/ship-aircraft.js; docs/adr/0220), on the
// real store, over a restart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { storeKit, ok } from './helpers/flight-store-kit.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';
import { carrierFile, shipMembers, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { createDirectory } = require('../src/facility/directory.js');
const { createShipAircraftFeed } = require('../src/flight-runtime/world-feed/ship-aircraft.js');

function feedKit(units = {}) {
  const directory = createDirectory([{ config: carrierFile() }]);
  const k = storeKit({ directory });
  const lookupsFor = () => fixtureLookups({ ...shipMembers(directory, () => 'STEADY'), unit: (id) => units[id] ?? null });
  const log = { warn: (m, d) => k.logs.push(d) };
  const start = () => {
    const store = k.make({ lookupsFor });
    return { store, feed: createShipAircraftFeed({ store, codes: k.codeAllocator, lookupsFor, wallClock: { now: () => k.t.wall }, log }) };
  };
  const line = (store, hat, subjectId, text) => {
    const out = store.enter({ hat, sessionHats: [hat], subjectId, text, basedOn: null, anyHat: true });
    assert.ok(out.ok, JSON.stringify(out.refusal));
    return out;
  };
  const jet = (store, spec) => ok(store, { source: 'world', shipAircraft: { ship: SHIP, ...spec } }).cause.subjectId;
  return { ...k, start, line, jet };
}

test('a jet on the launch list gets a flight with a code of its own, once, and it is there after a restart', () => {
  const k = feedKit({ 71: { callsign: 'Dagger11', type: 'FA-18C_hornet', group: null } });
  const { store, feed } = k.start();
  const id = k.jet(store, { unit: 71 });
  feed.tick();
  assert.equal(Object.keys(store.world().flights).length, 0);
  k.line(store, 'CV_HANDLER', id, 'LIST SIDE 405');
  feed.tick();
  feed.tick();
  const [f, ...others] = Object.values(store.world().flights);
  assert.equal(others.length, 0);
  assert.deepEqual([f.callsign, store.world().shipAircraft[id].flightId, k.codeAllocator.isAllocated(f.beacon.assigned ?? f.beacon)], ['DAGGER11', f.id, true]);
  const again = k.start().store.world();
  assert.deepEqual([again.shipAircraft[id].flightId, again.shipAircraft[id].side, again.shipAircraft[id].facts.launch.state], [f.id, '405', 'LISTED']);
});

test('a flight on the unit is tied before one is made', () => {
  const k = feedKit({ 71: { callsign: 'Enfield11', type: null, group: null } });
  const { store, feed } = k.start();
  const id = k.jet(store, { unit: 71, side: '405' });
  k.line(store, 'CV_HANDLER', id, 'LIST');
  const f = ok(store, { source: 'controller', hat: 'CV_PRIFLY', sessionHats: ['CV_PRIFLY'], create: { callsign: 'DAGGER11', rules: 'VFR', airborne: false } }).cause.subjectId;
  store.bind(f, { track: '71' });
  feed.tick();
  assert.deepEqual([Object.keys(store.world().flights), store.world().shipAircraft[id].flightId], [[f], f]);
});

test('a line that ties, names and ends is undone whole', () => {
  const k = feedKit();
  const { store } = k.start();
  const id = k.jet(store, {});
  const f = ok(store, { source: 'controller', hat: 'CV_PRIFLY', sessionHats: ['CV_PRIFLY'], create: { callsign: 'DAGGER11', rules: 'VFR', airborne: false } }).cause.subjectId;
  k.line(store, 'CV_PRIFLY', id, 'LINK DAGGER11 SIDE 405');
  assert.deepEqual([store.world().shipAircraft[id].flightId, store.world().shipAircraft[id].side], [f, '405']);
  k.start();
  const out = store.undo('CV_PRIFLY', ['CV_PRIFLY'], id);
  assert.ok(out.ok, JSON.stringify(out));
  assert.deepEqual([store.world().shipAircraft[id].flightId, store.world().shipAircraft[id].side], [null, null]);
});
