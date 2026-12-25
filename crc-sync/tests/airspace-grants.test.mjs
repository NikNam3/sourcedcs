// Permissions that come and go by themselves (docs/wip/DES-AIRSPACE.md §3.3, §3.4): a booked callsign may enter when its block goes
// hot, once per booking; a permission ends with its block, or when the flight left a place that has no bookings. Over a real
// flight store, the real world feed and the real airspace reader on a fake SOT.
import { trackerOf } from './helpers/tracker.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { AREAS, THEATER, at, msl } from './helpers/airspaces.mjs';
import { fakeAirspaceSot, bookingRecord, settled, low } from './helpers/fake-airspace-sot.mjs';
import { storeKit, create, ok, flightNamed, directoryOf } from './helpers/flight-store-kit.mjs';
import { fixtureLookups, INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { createAirspace } = require('../src/airspace/index.js');
const { airspaceLookups } = require('../src/flight-runtime/airspace-lookups.js');
const { createWorldFeed } = require('../src/flight-runtime/world-feed/ticker.js');
const { createWorldSend } = require('../src/flight-runtime/world-feed/world-send.js');
const { ROLES } = require('../src/facility/roles.js');

const high = { floor: msl(16000), ceiling: msl(25000) };
const booked = (id, block, from, to, callsigns) => bookingRecord(id, 'MOAE', block.floor, block.ceiling, at(from), at(to), callsigns);
const INSIDE = { 'P-7': [36.25, 36.75, 5000], 'LTAN-B': [37.98, 32.75, 5000], 'IR-107': [36.87, 33.87, 3000], MOAE: [37.4, 36.9, 8000] };
const OUTSIDE = [33, 31, 5000];

async function kitAt(hhmm, bookings = []) {
  const store0 = storeKit({ wall: at(hhmm) });
  const theater = { name: THEATER };
  const sot = fakeAirspaceSot({ areas: AREAS, bookings, now: () => store0.t.wall });
  const log = { warn: (m, d) => store0.logs.push(['warn', m, d]), error: () => {}, info: () => {} };
  const airspace = createAirspace({ directory: directoryOf(), theater: () => theater.name, wallClock: { now: () => store0.t.wall }, groundFt: () => null, log });
  const points = new Map();   // flight id -> [lat, lon, altFt]
  const track = (id) => { const p = points.get(id); return p ? { airborne: true, lat: p[0], lon: p[1], altFt: p[2], code: null } : null; };
  const lookupsFor = () => fixtureLookups({ roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR }, ...airspaceLookups(airspace.areas), track });
  const k = { sot, airspace, theater, t: store0.t, logs: store0.logs, points };
  k.boot = () => {
    k.store = store0.make({ lookupsFor });
    k.feed = createWorldFeed({ store: k.store, trackStore: { getAll: () => [], get: () => null, clears: 0 }, trackView: { trackOf: () => null, forget: () => {} },
      tracker: trackerOf({}, () => store0.t.wall), lookupsFor, airspaces: airspace.areas, clock: { now: () => store0.t.now }, wallClock: { now: () => store0.t.wall }, log });
  };
  k.to = (time) => { const d = at(time) - k.t.wall; k.t.wall += d; k.t.now += d; k.feed.tick(); };
  k.fl = (callsign) => flightNamed(k.store, callsign);
  k.make = (callsign, rules = 'IFR') => { ok(k.store, create('CD', callsign, { rules })); return k.fl(callsign).id; };
  k.of = (callsign) => Object.values(k.store.world().relations).filter(r => r.kind === 'airspaceEntry' && r.parties.some(p => p.flightId === k.fl(callsign).id));
  k.says = (callsign) => k.of(callsign).map(r => [r.values.bookingId, r.state, r.values.reason ?? r.values.by]);
  k.relation = (callsign, kind, args, relationId, hat = 'OPS') => ok(k.store, { source: 'controller', hat, sessionHats: [hat], subjectId: k.fl(callsign).id,
    relation: 'airspaceEntry', kind, args, ...(relationId ? { relationId, basedOnVersion: k.store.world().relations[relationId].version } : {}) });
  k.boot();
  airspace.start(sot);
  await settled();
  return k;
}

test('a booked callsign: permission when hot, X ENT stays taken back, also after a restart, over with the block', async () => {
  const k = await kitAt('1850', [booked(1, low, '1900', '2000', ['VIPER 11', 'COBRA21'])]);
  k.make('VIPER11');
  k.to('1859');
  assert.deepEqual(k.says('VIPER11'), []);
  k.to('1900');
  assert.deepEqual(k.says('VIPER11'), [['1', 'GRANTED', 'BOOKING']]);
  k.relation('VIPER11', 'end', { reason: 'TAKEN_BACK' }, k.of('VIPER11')[0].id);
  for (let i = 0; i < 10; i++) k.feed.tick();
  assert.deepEqual(k.says('VIPER11'), [['1', 'ENDED', 'TAKEN_BACK']]);
  k.boot();
  k.to('1930');
  assert.deepEqual(k.says('VIPER11'), [['1', 'ENDED', 'TAKEN_BACK']], 'a restart from the file gives nothing again');
  k.make('COBRA21');
  k.feed.tick();
  assert.deepEqual(k.says('COBRA21'), [['1', 'GRANTED', 'BOOKING']], 'a record made while it is hot');
  k.to('2000');
  assert.deepEqual(k.says('COBRA21'), [['1', 'ENDED', 'OVER']]);
  assert.deepEqual(k.logs, []);
});

test('booked in two blocks: the second permission comes when the first is over', async () => {
  const k = await kitAt('1850', [booked(1, low, '1900', '1930', ['VIPER11']), booked(2, high, '1900', '2000', ['VIPER11'])]);
  k.make('VIPER11');
  k.to('1900'); k.to('1929');
  assert.deepEqual(k.says('VIPER11'), [['1', 'GRANTED', 'BOOKING']]);
  k.to('1930');
  assert.deepEqual(k.says('VIPER11'), [['1', 'ENDED', 'OVER'], ['2', 'GRANTED', 'BOOKING']]);
});

test('a controller moved it to the other block: the block it left gives nothing again', async () => {
  const k = await kitAt('1850', [booked(1, low, '1900', '2000', ['VIPER11']), booked(2, high, '1900', '1930', [])]);
  k.make('VIPER11');
  k.to('1900');
  k.relation('VIPER11', 'regrant', { bookingId: '2' }, k.of('VIPER11')[0].id);
  k.to('1930'); k.feed.tick();
  assert.deepEqual(k.says('VIPER11'), [['2', 'ENDED', 'OVER']]);
});

test('a block put off while hot gives its permission again when it starts', async () => {
  const k = await kitAt('1850', [booked(1, low, '1900', '2100', ['VIPER11'])]);
  k.make('VIPER11');
  k.to('1900');
  k.sot.set(d => { d.bookings[0].startUtc = new Date(at('2000')).toISOString(); });
  await settled();
  k.to('1910');
  assert.deepEqual(k.says('VIPER11'), [['1', 'ENDED', 'OVER']]);
  k.to('2000');
  assert.deepEqual(k.says('VIPER11').at(-1), ['1', 'GRANTED', 'BOOKING']);
});

test('a cancelled booking ends it; the SOT away ends nothing, booked times still run', async () => {
  const k = await kitAt('1850', [booked(1, low, '1900', '2000', ['VIPER11']), booked(2, high, '1900', '2000', ['COBRA21'])]);
  k.make('VIPER11'); k.make('COBRA21');
  k.to('1900');
  k.sot.set(d => { d.bookings.shift(); });
  await settled();
  k.feed.tick();
  assert.deepEqual([k.says('VIPER11'), k.says('COBRA21')], [[['1', 'ENDED', 'OVER']], [['2', 'GRANTED', 'BOOKING']]]);
  k.sot.away();
  await settled();
  k.to('1959');
  k.make('HAWK31');
  k.relation('HAWK31', 'grant', { airspace: 'MOAE', bookingId: '2' });
  assert.equal(k.says('COBRA21')[0][1], 'GRANTED');
  k.to('2000');
  assert.deepEqual([k.says('COBRA21'), k.says('HAWK31')], [[['2', 'ENDED', 'OVER']], [['2', 'ENDED', 'OVER']]]);
});

test('before the first answer, and with no theater, nothing ends', async () => {
  const k = await kitAt('1850', [booked(1, low, '1900', '2000', ['VIPER11'])]);
  k.make('VIPER11');
  k.to('1900');
  k.theater.name = null;
  k.feed.tick();
  assert.equal(k.says('VIPER11')[0][1], 'GRANTED');
  k.theater.name = THEATER;
  k.airspace.stop();
  const unknown = createAirspace({ directory: directoryOf(), theater: () => THEATER, wallClock: { now: () => k.t.wall }, groundFt: () => null, log: console });
  const { overEntries } = require('../src/airspace/grants.js');
  assert.deepEqual(overEntries(k.store.world(), unknown.areas, () => null), []);
});

test('a place without bookings: the permission ends when the flight left it, not before it was there', async () => {
  for (const [id, rules, hat] of [['P-7', 'IFR', 'OPS'], ['IR-107', 'IFR', 'CD'], ['LTAN-B', 'VFR', 'CD']]) {
    const k = await kitAt('1900');
    const flight = k.make('VIPER11', rules);
    k.points.set(flight, OUTSIDE);
    k.relation('VIPER11', 'grant', { airspace: id, bookingId: null }, undefined, hat);
    const now = () => { k.feed.tick(); const [r] = k.of('VIPER11'); return [r.state, r.values.entered, r.values.reason]; };
    assert.deepEqual(now(), ['GRANTED', false, undefined], `${id} on its way`);
    k.points.set(flight, INSIDE[id]);
    assert.deepEqual(now(), ['GRANTED', true, undefined], `${id} inside`);
    k.points.delete(flight);
    assert.deepEqual(now(), ['GRANTED', true, undefined], `${id} no track`);
    k.points.set(flight, OUTSIDE);
    assert.deepEqual(now(), ['ENDED', true, 'LEFT'], `${id} left`);
  }
});

test('leaving a hot block changes nothing: it may come back while the block is hot', async () => {
  const k = await kitAt('1850', [booked(1, low, '1900', '2000', ['VIPER11'])]);
  const id = k.make('VIPER11');
  k.points.set(id, INSIDE.MOAE);
  k.to('1900');
  k.points.set(id, OUTSIDE);
  k.to('1910');
  assert.deepEqual(k.says('VIPER11'), [['1', 'GRANTED', 'BOOKING']]);
});

test('a refused grant is logged once per flight, airspace and booking', () => {
  const logs = [];
  const store = { world: () => ({ flights: { f1: { facts: {} } }, relations: {} }), apply: () => ({ ok: false, refusal: { refusal: 'AIRSPACE_COLD' } }) };
  const { send, endPass } = createWorldSend({ store, log: { warn: (...a) => logs.push(a) } });
  const grant = (airspace, bookingId) => ({ source: 'world', subjectId: 'f1', relation: 'airspaceEntry', kind: 'grant', args: { airspace, bookingId } });
  for (let i = 0; i < 3; i++) { send(grant('MOAE', '1')); send(grant('MOAN', '1')); send(grant('MOAE', '2')); endPass(); }
  assert.equal(logs.length, 3);
});
