import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { AREAS, THEATER, MOAE, MOAN, W12, LTAG_CZ, IR107, msl, fl, agl, at, NOW } from './helpers/airspaces.mjs';
import { fakeAirspaceSot, bookingRecord, settled, wholeArea, low } from './helpers/fake-airspace-sot.mjs';
import { directoryOf } from './helpers/flight-store-kit.mjs';
const require = createRequire(import.meta.url);
const { createAirspace } = require('../src/airspace/index.js');
const { createLookups } = require('../src/flight-runtime/lookups.js');
const { emptyWorld } = require('../src/flight/engine/world.js');

const directory = directoryOf();

/** The reader on a fake SOT, started; `now`, `theater` and `ground` are settable. */
async function reader({ areas = AREAS, bookings = [], start = true } = {}) {
  const t = { now: NOW, theater: THEATER, ground: null, warnings: [] };
  const sot = fakeAirspaceSot({ areas, bookings, now: () => t.now });
  const airspace = createAirspace({ directory, theater: () => t.theater, wallClock: { now: () => t.now }, groundFt: () => t.ground,
    log: { warn: (msg, extra) => t.warnings.push([msg, extra]), error: (msg, extra) => t.warnings.push([msg, extra]) } });
  if (start) { airspace.start(sot); await settled(); }
  return { ...airspace, areas: airspace.areas, sot, t };
}
const ids = (list) => list.map(x => x.id ?? x.airspaceId);

test('nothing is known before the first answer, and nobody owns any airspace', async (c) => {
  const r = await reader({ start: false });
  assert.equal(r.areas.state(), 'NONE');
  assert.equal(r.areas.get('W-12'), null);
  assert.deepEqual(r.areas.all(), []);
  assert.equal(r.areas.jurisdictionAt({ lat: 37, lon: 35.43, altFt: 1000 }), null);
  r.start(r.sot);
  c.after(() => r.stop());
  await settled();
  assert.equal(r.areas.state(), 'OK');
  assert.equal(r.areas.get('W-12').name, 'W-12');
  assert.equal(r.areas.get('w-12'), null, 'an id is exact');
});

test('without a SOT nothing is ever known', async () => {
  const r = await reader({ start: false });
  r.start(null);
  await settled();
  assert.equal(r.areas.state(), 'NONE');
});

test('the SOT away: the last answer stays, marked old, and booked times still run', async (c) => {
  const r = await reader({ bookings: [bookingRecord(1, 'MOAE', low.floor, low.ceiling, at('1850'), at('1930'))] });
  c.after(() => r.stop());
  assert.deepEqual(ids(r.areas.running('MOAE')), []);
  assert.deepEqual(ids(r.areas.coming('MOAE')), ['1']);
  r.sot.away();
  await settled();
  assert.equal(r.areas.state(), 'OLD');
  r.t.now = at('1900');
  assert.deepEqual(ids(r.areas.running('MOAE')), ['1']);
  r.t.now = at('1930');
  assert.deepEqual(ids(r.areas.running('MOAE')), []);
  assert.equal(r.areas.booking('1').id, '1', 'a booking that is over is still known');
  r.sot.back();
  await settled();
  assert.equal(r.areas.state(), 'OK');
});

test('only the loaded theater shows, and nothing without one', async (c) => {
  const elsewhere = { ...MOAE, theater: 'Caucasus', name: 'OTHER' };
  const r = await reader({ areas: [MOAE, elsewhere], bookings: [bookingRecord(8, 'MOAE', null, null, at('1800'), at('1900'), [], 'Caucasus')] });
  c.after(() => r.stop());
  assert.equal(r.areas.get('MOAE').name, 'MOA EAST');
  assert.deepEqual(r.areas.running('MOAE'), []);
  const before = r.areas.version();
  r.t.theater = 'Caucasus';
  assert.notEqual(r.areas.version(), before);
  assert.equal(r.areas.get('MOAE').name, 'OTHER');
  assert.deepEqual(ids(r.areas.running('MOAE')), ['8']);
  r.t.theater = null;
  assert.deepEqual(r.areas.all(), []);
});

test('a Position no facility file has is left out and logged, the area stays', async (c) => {
  const r = await reader({ areas: [{ ...MOAE, controllingPositionId: 'NOBODY' }, { ...LTAG_CZ, ownerPositionIds: ['LC', 'NOBODY'] }] });
  c.after(() => r.stop());
  assert.equal(r.areas.get('MOAE').controllingPositionId, null);
  assert.equal(r.areas.get('MOAE').usingPositionId, 'OPS');
  assert.deepEqual(r.areas.get('LTAG-CZ').ownerPositionIds, ['LC']);
  assert.deepEqual(r.t.warnings.map(([, e]) => [e.airspaceId, e.positionId]), [['MOAE', 'NOBODY'], ['LTAG-CZ', 'NOBODY']]);
});

test('a code that is a word of the commands is not offered as an area, and is logged', async (c) => {
  const r = await reader({ areas: [...AREAS, { ...MOAN, airspaceId: 'HOT', name: 'a' }, { ...MOAN, airspaceId: 'FF', name: 'b' }, { ...MOAN, airspaceId: 'DOWNWIND', name: 'c' }] });
  c.after(() => r.stop());
  assert.deepEqual(ids(r.areas.all()).sort(), ids(AREAS).sort());
  assert.deepEqual(r.t.warnings.map(([, e]) => e.airspaceId), ['HOT', 'FF', 'DOWNWIND']);
});

test('a booking without its own limits has its area\'s', async (c) => {
  const r = await reader({ bookings: [bookingRecord(1, 'MOAE', null, msl(9000), at('1800'), at('1900'), ['VIPER 11'])] });
  c.after(() => r.stop());
  assert.deepEqual(r.areas.booking('1'), { id: '1', airspaceId: 'MOAE', startMs: at('1800'), endMs: at('1900'), floor: msl(5000), ceiling: msl(9000), callsigns: ['VIPER 11'] });
  assert.equal(r.areas.booking('nope'), null);
});

test('inside: the outline and the area\'s own band, or the band asked for', async (c) => {
  const r = await reader({ areas: [...AREAS, { ...W12, airspaceId: 'SHAPELESS', name: 's', geometry: null }, { ...MOAN, airspaceId: 'GROUND', name: 'g', floor: agl(500), ceiling: agl(2000) }] });
  c.after(() => r.stop());
  const east = { lat: 37.4, lon: 36.9, altFt: 12000 };
  assert.equal(r.areas.isInside('MOAE', east), true);
  assert.equal(r.areas.isInside('MOAE', { ...east, altFt: 4000 }), false);
  assert.equal(r.areas.isInside('MOAE', east, { floor: msl(16000), ceiling: msl(25000) }), false);
  assert.equal(r.areas.isInside('MOAE', { ...east, lon: 34 }), false);
  assert.equal(r.areas.isInside('MOAE', { ...east, altFt: null }), null, 'cannot be judged');
  assert.equal(r.areas.isInside('SHAPELESS', east), null);
  assert.equal(r.areas.isInside('NOPE', east), null);
  assert.equal(r.areas.isInside('IR-107', { lat: 37.42, lon: 35.2, altFt: 900 }), false, 'under the floor of that leg');
  assert.equal(r.areas.isInside('IR-107', { lat: 37.42, lon: 35.2, altFt: 1500 }), true);
  r.t.ground = 3000;
  assert.equal(r.areas.isInside('GROUND', { lat: 38, lon: 35.2, altFt: 5000 }), true);
  assert.equal(r.areas.isInside('GROUND', { lat: 38, lon: 35.2, altFt: 3400 }), false);
});

test('whose airspace a point is in', async (c) => {
  const r = await reader({ areas: [...AREAS, { ...LTAG_CZ, airspaceId: 'GOLF', name: 'g', airspaceClass: 'G', geometry: { ...LTAG_CZ.geometry, centre: { lat: 45, lon: 45 } } }] });
  c.after(() => r.stop());
  const who = (lat, lon, altFt) => r.areas.jurisdictionAt({ lat, lon, altFt });
  assert.deepEqual(who(37, 35.43, 1000), { airspaceId: 'LTAG-CZ', name: 'LTAG CTR (control zone)', positionIds: ['LC', 'GC'], airspaceClass: 'D' });
  assert.equal(who(37, 35.43, 4000).airspaceId, 'LTAG-RAPCON');
  assert.equal(who(37, 35.43, 28001).airspaceId, 'SYRIA-CENTER');
  assert.equal(who(37.98, 32.75, 5000).airspaceClass, 'B');
  assert.equal(who(50, 50, 5000), null, 'outside every area');
  assert.equal(who(45, 45, 1000), null, 'Class G is nobody\'s');
  assert.equal(who(37, 35.43, undefined), null, 'a point that cannot be judged');
});

test('a surface area: Class B, C, D or E from the surface (P/CG SURFACE AREA)', async (c) => {
  const r = await reader({ areas: [...AREAS, { ...LTAG_CZ, airspaceId: 'ECHO', name: 'e', airspaceClass: 'E', floor: msl(700), geometry: { ...LTAG_CZ.geometry, centre: { lat: 45, lon: 45 } } }] });
  c.after(() => r.stop());
  const at_ = (lat, lon, altFt) => r.areas.inSurfaceArea({ lat, lon, altFt });
  assert.equal(at_(37, 35.43, 1000), true);
  assert.equal(at_(37, 35.43, 4000), false, 'unclassified');
  assert.equal(at_(45, 45, 1000), false, 'a floor above the surface');
  assert.equal(at_(50, 50, 1000), false);
  assert.equal(at_(37, 35.43, null), null);
});

test('the route fixes, and a change is told once it says something new', async (c) => {
  const r = await reader({ areas: [MOAE, IR107] });
  c.after(() => r.stop());
  assert.deepEqual(r.areas.routeFixes().map(f => f.name), ['ALFA', 'BRAVO', 'CHARL', 'DELTA']);
  let told = 0;
  r.areas.onChange(() => { told += 1; });
  r.sot.set(() => {});
  await settled();
  assert.equal(told, 0);
  r.sot.set((d) => { d.areas[0].ceiling = fl(280); });
  await settled();
  assert.equal(told, 1);
  assert.deepEqual(r.areas.get('MOAE').ceiling, fl(280));
});

test('refresh() settles after a read that began after the call', async (c) => {
  const r = await reader({});
  c.after(() => r.stop());
  const first = r.sot.send('bookings', 'airspace', { op: 'book', booking: { airspaceRef: { theater: THEATER, airspaceId: 'MOAE' }, startUtc: new Date(NOW).toISOString(), endUtc: new Date(at('1942')).toISOString(), ...wholeArea, bookedBy: { sub: 'a', name: 'A' } } }, { sub: 'a', name: 'A' });
  await first;
  await r.refreshBookings();
  assert.equal(r.areas.running('MOAE').length, 1);
});

test('the lookups: an area whose owners sit in two Facilities is one entry per Facility; without the SOT no Facility is next', async (c) => {
  const shared = { ...AREAS.find(a => a.airspaceId === 'SYRIA-CENTER'), ownerPositionIds: ['CTR', 'AP'] };
  const r = await reader({ areas: [LTAG_CZ, shared].map(a => ({ ...a, excludes: [] })), start: false });
  c.after(() => r.stop());
  // LC's flight, 8 NM east of the field and eastbound
  const track = { lat: 37, lon: 35.6, altFt: 5000, courseDeg: 90 };
  const world = emptyWorld();
  world.flights.f1 = { id: 'f1', bindings: { track: 7 }, facts: { vertical: { state: 'NONE', values: {} } } };
  const lookups = createLookups({ directory, positionStores: new Map(), trackStore: { get: () => ({ id: 7 }) }, trackView: { viewOf: () => track },
    pointIndex: () => null, airspaces: r.areas, planTargetOf: () => null, filedPlanOf: () => null })(world);
  const own = directory.transfersFrom('AP');
  assert.deepEqual(lookups.routes('AP', 'f1'), own);
  r.start(r.sot);
  await settled();
  assert.deepEqual(lookups.routes('AP', 'f1').slice(own.length).map(x => x.to), ['CTR']);
  assert.equal(lookups.inAirspace('f1', 'CTR'), true);
  assert.equal(lookups.inAirspace('f1', 'AP'), true);
  assert.equal(lookups.inAirspace('f1', 'LC'), false);
});
