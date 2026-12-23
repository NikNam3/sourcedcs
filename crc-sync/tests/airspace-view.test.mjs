// What one controller is sent of the airspaces (docs/wip/DES-AIRSPACE.md §3.4, AIRSPACE-PLAN.md "Shapes"). It is 1842 mission time, 1942 real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { msl, MOAE, IR107, AREAS } from './helpers/airspaces.mjs';
import { airspaceKit, booked, as, entered } from './helpers/airspace-kit.mjs';

const require = createRequire(import.meta.url);
const { viewFor } = require('../src/airspace/view.js');
const { timesAt } = require('../src/airspace/times.js');

const LOW = { floor: msl(5000), ceiling: msl(15000) };
const HIGH = { floor: msl(16000), ceiling: msl(25000) };
const view = (k, ...hats) => viewFor(hats, { areas: k.areas, world: k.store.world(), pointOf: (id) => k.points.get(id) ?? null,
  times: timesAt({ missionNow: k.t.now, realNow: k.t.wall }) });
const row = (k, id, ...hats) => view(k, ...hats).rows.find(r => r.bookingId === id);

test('hot rows by code and floor, then what needs a permission and has one, then the next twelve hours by start', async () => {
  const k = await airspaceKit({ bookings: [booked(5, LOW, '0645', '0800', [], 1, 'MOAN'), booked(3, LOW, '0630', '0700', [], 1), booked(4, LOW, '1945', '2045'),
    booked(2, HIGH, '1830', '1900'), booked(1, LOW, '1800', '1930'), booked(6, { floor: null, ceiling: null }, '1800', '1900', [], 0, 'BULL'),
    booked(7, LOW, '1700', '1800')] });
  for (const [callsign, airspace] of [['VIPER11', 'P-7'], ['COBRA21', 'IR-107']]) entered(k, k.make(callsign), airspace);
  entered(k, k.make('NASA1', { rules: 'VFR' }), 'LTAN-B');
  assert.deepEqual(view(k).rows.map(r => [r.key, r.airspaceId, r.hot, r.block, r.start, r.end]), [
    ['6', 'BULL', true, 'FL300–FL450', '1800', '1900'],
    ['1', 'MOAE', true, '5000–15000', '1800', '1930'],
    ['2', 'MOAE', true, '16000–25000', '1830', '1900'],
    ['IR-107', 'IR-107', null, null, null, null],
    ['LTAN-B', 'LTAN-B', null, 'GND–10000', null, null],
    ['P-7', 'P-7', null, 'GND–UNL', null, null],
    ['4', 'MOAE', false, '5000–15000', '1945', '2045'],
    ['3', 'MOAE', false, '5000–15000', '0630', '0700'],
  ]);
  const free = view(k).rows.find(r => r.key === 'P-7');
  assert.equal(free.bookingId, null);
  assert.equal(free.mayChange, false);
  assert.deepEqual(free.callsigns.map(c => c.callsign), ['VIPER11']);
});

test('a hot row has the flights let in, and the booked callsigns nobody has a record of', async () => {
  const k = await airspaceKit({ bookings: [booked(1, LOW, '1800', '1930', ['UZI31', 'VIPER 11'])] });
  const viper = k.make('VIPER11');
  const cobra = k.make('COBRA21');
  entered(k, viper, 'MOAE', '1');
  entered(k, cobra, 'MOAE', '1');
  k.points.set(viper, { lat: 37.4, lon: 36.9, altFt: 10000 });
  k.points.set(cobra, { lat: 37.4, lon: 36.9, altFt: 20000 });
  assert.deepEqual(row(k, '1').callsigns, [
    { callsign: 'COBRA21', flightId: cobra, inside: false, waiting: false },
    { callsign: 'VIPER11', flightId: viper, inside: true, waiting: false },
    { callsign: 'UZI31', flightId: null, inside: false, waiting: true },
  ]);
  const entry = Object.values(k.store.world().relations).find(r => r.parties[0].flightId === viper);
  k.store.apply({ source: 'controller', hat: 'CTR', sessionHats: ['CTR'], subjectId: viper, relation: 'airspaceEntry', relationId: entry.id,
    basedOnVersion: entry.version, kind: 'end', args: { reason: 'TAKEN_BACK' } });
  assert.deepEqual(row(k, '1').callsigns.map(c => c.callsign), ['COBRA21', 'UZI31'], 'one without permission is not in it');
});

test('a coming row has the booked callsigns as booked', async () => {
  const k = await airspaceKit({ bookings: [booked(4, LOW, '1945', '2045', ['VIPER 11', 'UZI31'])] });
  const viper = k.make('VIPER11');
  assert.deepEqual(row(k, '4').callsigns, [{ callsign: 'VIPER 11', flightId: viper, inside: false, waiting: false },
    { callsign: 'UZI31', flightId: null, inside: false, waiting: false }]);
});

test('who may change an area, and the words it takes now', async () => {
  const k = await airspaceKit({ bookings: [booked(1, LOW, '1800', '1930')] });
  for (const hat of ['OPS', 'CTR']) {
    assert.equal(row(k, '1', hat).mayChange, true);
    assert.deepEqual(view(k, hat).words.MOAE, ['COLD']);
    assert.deepEqual(view(k, hat).words.MOAN, ['HOT']);
    assert.ok(!Object.hasOwn(view(k, hat).words, 'P-7'));
  }
  assert.equal(row(k, '1', 'GC').mayChange, false);
  assert.deepEqual(view(k, 'GC').words, {});
});

test('the area\'s own using Position changes it, whichever it is; OPS only when the area names it', async () => {
  const areas = AREAS.map(a => (a.airspaceId === 'MOAE' ? { ...a, usingPositionId: 'AP' } : a));
  const k = await airspaceKit({ areas, bookings: [booked(1, LOW, '1800', '1930')] });
  for (const hat of ['AP', 'CTR']) assert.equal(row(k, '1', hat).mayChange, true, hat);
  assert.equal(row(k, '1', 'OPS').mayChange, false);
  assert.ok(!Object.hasOwn(view(k, 'OPS').words, 'MOAE'));
  assert.deepEqual(view(k, 'AP').words, { MOAE: ['COLD'] });
});

test('a prohibited area always has its row for its using Position, to let flights in; for the others only while one is (H307)', async () => {
  const k = await airspaceKit();
  const p7 = (...hats) => view(k, ...hats).rows.find(r => r.key === 'P-7');
  assert.deepEqual(p7('OPS'), { key: 'P-7', airspaceId: 'P-7', bookingId: null, hot: null, block: 'GND–UNL', start: null, end: null, callsigns: [],
    mayChange: true });
  for (const hat of ['CTR', 'AP']) assert.equal(p7(hat), undefined, hat);
  entered(k, k.make('VIPER11'), 'P-7');
  assert.deepEqual([p7('CTR').mayChange, p7('CTR').callsigns.map(c => c.callsign)], [false, ['VIPER11']]);
  const ir = await airspaceKit();
  entered(ir, ir.make('COBRA21'), 'IR-107');
  assert.equal(view(ir, 'OPS').rows.find(r => r.key === 'IR-107').mayChange, false, 'an IR route is the flight\'s controller\'s, on the strip');
  const other = await airspaceKit({ areas: AREAS.map(a => (a.airspaceId === 'P-7' ? { ...a, usingPositionId: 'CTR' } : a)) });
  assert.equal(view(other, 'CTR').rows.find(r => r.key === 'P-7').mayChange, true);
  assert.equal(view(other, 'OPS').rows.find(r => r.key === 'P-7'), undefined);
});

test('times follow the mission clock', async () => {
  const k = await airspaceKit({ bookings: [booked(1, LOW, '1800', '1930')] });
  k.t.now += 5 * 60000;
  assert.deepEqual([row(k, '1').start, row(k, '1').end], ['1805', '1935']);
});

test('an area is sent with its limits in words and its outline; a route with its legs', async () => {
  const { areas } = view(await airspaceKit(), 'OPS');
  assert.deepEqual(areas.find(a => a.id === 'MOAE'), { id: 'MOAE', name: 'MOA EAST', kind: 'AREA', type: 'MOA', airspaceClass: null, limits: '5000–FL300', alwaysHot: false,
    bookable: true, mayChange: true, geometry: MOAE.geometry });
  const { owners, floorFt } = areas.find(x => x.kind === 'JURISDICTION');
  assert.ok(owners.length > 0 && Number.isFinite(floorFt), 'the sign-on map needs who owns an area and which layer it is');
  const p7 = areas.find(a => a.id === 'P-7');
  assert.deepEqual([p7.alwaysHot, p7.bookable, p7.mayChange, p7.limits], [true, false, false, 'GND–UNL']);
  assert.equal(areas.find(a => a.id === 'LTAN-B').airspaceClass, 'B');
  const route = areas.find(a => a.id === 'IR-107');
  assert.equal(route.limits, null);
  assert.equal(route.defaultWidthNm, 6);
  assert.deepEqual(route.legs[1], { fix: IR107.legs[1].fix, widthNm: 4, limits: '500 AGL–5000' });
  assert.ok(!Object.hasOwn(route, 'geometry'));
});

test('without an answer from the SOT there is nothing but the state', async () => {
  const k = await airspaceKit({ sot: null });
  assert.deepEqual(view(k, 'OPS'), { state: 'NONE', areas: [], rows: [], words: {} });
  assert.deepEqual(as('OPS').hats, ['OPS']);
});
