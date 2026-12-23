// The real lookups (STATE-MODEL-PLAN-S2 Task 8; the S2 handoff's table; questions.md Q16, Q26, Q30, Q32, Q35): every
// member of the Lookups the flight machines read, over the Incirlik fixture directory (Task 3), a real position store
// (AP and GC staffed; CD covered by GC, LC and PAR by AP), the world the lookups are bound to and the track view.
// Every lookup of an unknown id answers null, [] or false.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createLookups } = require('../src/flight-runtime/lookups.js');
const { createStaffing } = require('../src/flight-runtime/staffing.js');
const { createTrackView } = require('../src/flight-runtime/track-view.js');
const { createDirectory } = require('../src/facility/directory.js');
const { createPlanRouting } = require('../src/flight-runtime/plans/routing.js');
const { PositionStore } = require('../src/positions/position-store.js');
const { ROLES } = require('../src/facility/roles.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { newFlight } = require('../src/flight/record.js');

const FIXTURES = path.join(import.meta.dirname, 'fixtures/facility-s2');
const read = (name) => ({ config: JSON.parse(fs.readFileSync(path.join(FIXTURES, `efsp-facility-${name}.json`), 'utf8')) });
const INCIRLIK = createDirectory([read('incirlik')]);
const ALL = createDirectory([read('konya'), read('center'), read('incirlik')]);

const THR05 = { lat: 36.99382, lon: 35.41255 };
const KT = 0.514444;

/** One position store per Facility of `directory`, its consolidation from the directory (P3). */
function storesOf(directory) {
  return new Map(directory.facilityIds().map((f) => {
    const positions = directory.positionsOf(f);
    const consolidation = Object.fromEntries(positions.map(p => [p, directory.consolidationOf(p)]));
    return [f, new PositionStore(positions, { consolidation })];
  }));
}
const STORES = storesOf(INCIRLIK);
STORES.get('INCIRLIK').setSignedOnPositions('u1', 'U1', ['GC']);
STORES.get('INCIRLIK').setSignedOnPositions('u2', 'U2', ['AP']);

/** A track store fake over `tracks` (src/tracks.js get: either id type). */
const trackStoreOf = (...tracks) => ({ get: (id) => tracks.find(t => String(t.id) === String(id)) ?? null });
/** An airspace store fake. */
const airspacesOf = ({ at = () => null } = {}) => ({ jurisdictionAt: at, inSurfaceArea: () => null, ownersAround: () => [] });
const viewOf = (directory, airspaces) => createTrackView({ directory, missionData: () => ({ airports: [] }),
  pointIndex: () => null, airspaces, phaseConfig: { minGroundSpeedKt: 50, minAglFt: 200 },
  transponders: { transponderOf: () => null }, convergenceAt: () => 0, pressureAltFt: () => null, now: () => 0 });
const INDEX = { navPoints: new Map([['TARSU', { lat: 37.1, lon: 35.6 }]]), airports: new Map([['LTAG', THR05]]),
  routeFixes: new Map([['KEMER', { lat: 37.3, lon: 35.9 }]]), published: new Map() };

/** Lookups bound to `world`, `over` replacing any dep; `over.fed` the tracks Task 10's feed has passed to the view. */
function lookupsOf(world = emptyWorld(), over = {}) {
  const { fed = [], ...rest } = over;
  const airspaces = rest.airspaces ?? airspacesOf();
  const directory = rest.directory ?? INCIRLIK;
  const trackView = rest.trackView ?? viewOf(directory, airspaces);
  for (const t of fed) trackView.trackOf(t);
  const deps = { directory, positionStores: STORES, trackStore: trackStoreOf(), airspaces, pointIndex: () => INDEX,
    planTargetOf: () => null, filedPlanOf: () => null, ...rest, trackView };
  return createLookups(deps)(world);
}

/** A world with flights `[id, spec]`, spec: { surface: [state, values], clearance: [state, values], beacon, life, track }. */
function worldWith(...flights) {
  const world = emptyWorld();
  for (const [id, s = {}] of flights) {
    const f = newFlight({ id, callsign: `C${id}`, rules: 'IFR', beacon: s.beacon ?? null,
      init: { surface: { airborne: false }, control: { holder: 'CD' } } });
    if (s.surface) f.facts.surface = { state: s.surface[0], values: { ...f.facts.surface.values, ...s.surface[1] }, version: 1 };
    if (s.clearance) f.facts.clearance = { state: s.clearance[0], values: { ...f.facts.clearance.values, ...s.clearance[1] }, version: 1 };
    if (s.life) f.life = s.life;
    if (s.track !== undefined) f.bindings = { track: s.track };
    world.flights[id] = f;
  }
  return world;
}

test('the directory members (facility files, Q16)', () => {
  const L = lookupsOf();
  assert.equal(L.isPosition('LC'), true);
  assert.equal(L.isPosition('CTR'), false);
  assert.equal(L.roleOf('AP'), ROLES.AP);
  assert.equal(L.roleOf('X'), null);
  assert.deepEqual(L.positionsWithRole(ROLES.GC), ['GC']);
  assert.deepEqual(L.positionsWithRole('NOPE'), []);
  assert.equal(L.facilityOf('PAR'), 'INCIRLIK');
  assert.equal(L.facilityOf('X'), null);
  assert.equal(L.mayCreate('CD'), true);
  assert.equal(L.mayCreate('LC'), false);
  assert.equal(L.mayCreate('X'), false);
  assert.equal(L.fieldOf('LTAG/05'), 'LTAG');
  assert.equal(L.fieldOf('LTAG/99'), null);
  assert.deepEqual(L.runwayEnds('LTAG/23'), ['LTAG/05', 'LTAG/23']);
  assert.deepEqual(L.runwayEnds('X'), []);
  assert.deepEqual(L.fieldsOf('CD'), ['LTAG']);
  assert.deepEqual(L.fieldsOf('X'), []);
  assert.equal(L.towered('LTAG'), true);
  assert.equal(L.towered('LTAC'), null, 'a field it does not know');
  assert.equal(L.runwayOwner('LTAG'), 'LC');
  assert.equal(L.movementAreaOwner('LTAG'), 'GC');
  assert.equal(L.runwayOwner('X'), null);
  assert.equal(L.releaseOwner('LTAG/05'), 'AP');
  assert.equal(L.releaseOwner('X'), null);
  assert.deepEqual(L.luawRules('LTAG/05'), { nightIntersections: [], notVisible: [], departurePointVisible: true });
  assert.equal(L.luawRules('X'), null);
});

test('the directory gains fieldsOfFacility and endsOfField (Task 7, daylight, onRunway)', () => {
  assert.deepEqual(ALL.fieldsOfFacility('INCIRLIK'), ['LTAG']);
  assert.deepEqual(ALL.fieldsOfFacility('KONYA').sort(), ['LTAN', 'LTAZ']);
  assert.deepEqual(ALL.fieldsOfFacility('CENTER'), []);
  assert.deepEqual(ALL.fieldsOfFacility('X'), []);
  assert.deepEqual(INCIRLIK.endsOfField('LTAG'), ['LTAG/05', 'LTAG/23']);
  assert.deepEqual(INCIRLIK.endsOfField('X'), []);
});

test('staffed: someone holds or covers the Position (today\'s isPresent); hatsOf: Primary plus what it covers', () => {
  const L = lookupsOf();
  assert.equal(L.staffed('AP'), true, 'Primary');
  assert.equal(L.staffed('CD'), true, 'covered by GC');
  assert.equal(L.staffed('OPS'), false, 'nobody, and no consolidation');
  assert.equal(L.staffed('X'), false);
  const staffing = createStaffing({ directory: INCIRLIK, positionStores: STORES });
  assert.deepEqual(staffing.hatsOf('u1'), ['CD', 'GC']);
  assert.deepEqual(staffing.hatsOf('u2'), ['LC', 'AP', 'PAR'], 'in the order of the file, the way a flight goes');
  assert.deepEqual(staffing.hatsOf('nobody'), []);
  assert.deepEqual(staffing.hatsOf(null), []);
  // S4 Task 14 (7210.3 10-3-8): what the controller working a Position also works, covered Positions included.
  assert.deepEqual(staffing.holderHats('LC'), ['LC', 'AP', 'PAR']);
  assert.deepEqual(staffing.holderHats('CD'), ['CD', 'GC'], 'covered by GC: GC\'s controller');
  assert.deepEqual(staffing.holderHats('OPS'), [], 'nobody works it');
  assert.equal(L.holderHats('LC').length, 3, 'the lookup is the staffing one');
});

test('hatsOf across Facilities: in their display order', () => {
  const stores = storesOf(ALL);
  stores.get('INCIRLIK').setSignedOnPositions('u1', 'U1', ['PAR']);
  stores.get('CENTER').setSignedOnPositions('u1', 'U1', ['CTR']);
  const staffing = createStaffing({ directory: ALL, positionStores: stores });
  assert.deepEqual(staffing.hatsOf('u1'), ['PAR', 'CTR']);
  assert.equal(staffing.staffed('CTR'), true);
  assert.equal(staffing.staffed('KONYA_LC'), false);
});

test('planTarget from the late-bound planTargetOf (P4); null before Task 14 binds it', () => {
  const world = worldWith(['f1']);
  assert.equal(lookupsOf(world).planTarget('f1'), null);
  const seen = [];
  const L = lookupsOf(world, { planTargetOf: (id, w) => { seen.push([id, w]); return id === 'f1' ? 'CD' : null; } });
  assert.equal(L.planTarget('f1'), 'CD');
  assert.equal(L.planTarget('f9'), null);
  assert.deepEqual(seen[0], ['f1', world]);
});

test('filedPlan from the late-bound filedPlanOf; the world\'s reads are world-reads.js, not lookups (R2 M6)', () => {
  const world = worldWith(['p']);
  const filed = { p: { departure: 'LTAG', destination: 'LTAC' } };
  const L = lookupsOf(world, { filedPlanOf: (id) => filed[id] ?? null });
  assert.deepEqual(L.filedPlan('p'), { departure: 'LTAG', destination: 'LTAC' });
  assert.equal(L.filedPlan('f9'), null);
  assert.equal(lookupsOf(world).filedPlan('p'), null, 'nothing bound yet (P4)');
  for (const gone of ['departureField', 'destinationField', 'releaseSwitch', 'codeHeldBy']) assert.equal(gone in L, false, gone);
});

test('daylight at the field\'s first runway threshold, in mission time (sun.js)', () => {
  const L = lookupsOf();
  assert.equal(L.daylight('LTAG', Date.UTC(2026, 5, 21, 10, 0)), 'DAY');
  assert.equal(L.daylight('LTAG', Date.UTC(2026, 5, 21, 22, 0)), 'NIGHT');
  assert.equal(L.daylight('LTAC', Date.UTC(2026, 5, 21, 10, 0)), null);
  assert.equal(L.daylight('LTAG', undefined), null);
});

test('track(flightId) reads the bound track (S5) through the track view; unbound or gone is null (Q32 c)', () => {
  const t7 = { id: 7, category: 1, coalition: 2, lat: THR05.lat, lon: THR05.lon, alt: 3000, course: 90, heading: 90,
    groundSpeed: 200 * KT };
  const world = worldWith(['b', { track: '7' }], ['u'], ['gone', { track: 8 }]);
  const airspaces = airspacesOf();
  const trackView = viewOf(INCIRLIK, airspaces);
  trackView.trackOf(t7);
  const L = lookupsOf(world, { trackStore: trackStoreOf(t7), trackView, airspaces });
  assert.equal(L.track('b').courseDeg, 90);
  assert.equal(L.track('b'), L.track('b'), 'one view per track update, not per lookup call');
  assert.equal(L.track('u'), null, 'unbound');
  assert.equal(L.track('gone'), null, 'the track left the picture');
  assert.equal(L.track('f9'), null);
  // R2 M11: a lookup is a read; a track the feed has not passed to the view yet is not known, and no sample is taken
  let samples = 0;
  const unfed = viewOf(INCIRLIK, airspaces);
  const counting = { viewOf: unfed.viewOf, trackOf: (t) => { samples += 1; return unfed.trackOf(t); } };
  const fresh = lookupsOf(world, { trackStore: trackStoreOf(t7), trackView: counting });
  assert.equal(fresh.track('b'), null, 'not yet seen by the feed');
  assert.equal(samples, 0, 'the lookup recorded no sample');
  assert.equal(unfed.viewOf('7') ?? null, null);
});

test('inAirspace: the Position owns the area at the bound track\'s point; outside every area nobody does (IN_AIRSPACE; Q30, R2 M8)', () => {
  const t7 = { id: 7, category: 1, lat: 37, lon: 35.5, alt: 3048, course: 90, groundSpeed: 100 };
  const asked = [];
  const rapcon = { airspaceId: 'R', name: 'R', positionIds: ['AP'], airspaceClass: null };
  const airspaces = airspacesOf({ at: (p) => { asked.push(p); return rapcon; } });
  const world = worldWith(['b', { track: 7 }], ['u']);
  const L = lookupsOf(world, { trackStore: trackStoreOf(t7), airspaces, fed: [t7] });
  assert.equal(L.inAirspace('b', 'AP'), true);
  assert.equal(L.inAirspace('b', 'LC'), false);
  assert.deepEqual(asked[0], { lat: 37, lon: 35.5, altFt: 10000 });
  assert.equal(L.inAirspace('u', 'AP'), false, 'no track proves nothing');
  assert.equal(L.inAirspace('f9', 'AP'), false);
  // outside every area the store answers null (Class G, no fallback Facility: Task 16)
  assert.equal(lookupsOf(world, { trackStore: trackStoreOf(t7), airspaces: airspacesOf(), fed: [t7] }).inAirspace('b', 'AP'), false, 'Class G');
});

test('isFix: the mission\'s nav points and the ROUTE fixes of the point index; not an airport', () => {
  const L = lookupsOf();
  assert.equal(L.isFix('TARSU'), true);
  assert.equal(L.isFix('kemer'), true);
  assert.equal(L.isFix('LTAG'), false);
  assert.equal(L.isFix('NOWHERE'), false);
  assert.equal(L.isFix(undefined), false);
  assert.equal(lookupsOf(emptyWorld(), { pointIndex: () => null }).isFix('TARSU'), false);
});

test('isAirport: a mission airport by its ICAO, case aside; a fix is none', () => {
  const L = lookupsOf();
  assert.equal(L.isAirport('LTAG'), true);
  assert.equal(L.isAirport('ltag'), true);
  assert.equal(L.isAirport('TARSU'), false);
  assert.equal(L.isAirport(undefined), false);
  assert.equal(lookupsOf(emptyWorld(), { pointIndex: () => null }).isAirport('LTAG'), false);
});

test('routes(from, flightId): the file\'s transfers, plus the cross-Facility ones by the next airspace (Task 7, Q30)', () => {
  assert.deepEqual(lookupsOf().routes('CD'), [{ from: 'CD', to: 'GC', flow: 'outbound' }]);
  assert.deepEqual(lookupsOf().routes('X'), []);
  // An eastbound track from Incirlik at FL200; the Center's area starts 10 NM east.
  const t7 = { id: 7, category: 1, coalition: 2, lat: 37, lon: 35.42, alt: 20000 * 0.3048, course: 90, groundSpeed: 250 * KT };
  const eastOf = 35.42 + 10 / (60 * Math.cos(37 * Math.PI / 180));
  const centre = { airspaceId: 'LTAA', name: 'LTAA', positionIds: ['CTR'], airspaceClass: null };
  const rapcon = { airspaceId: 'R', name: 'R', positionIds: ['AP', 'PAR'], airspaceClass: null };
  const at = ({ lon }) => (lon >= eastOf ? centre : rapcon);
  const world = worldWith(['b', { track: 7, clearance: ['CLEARED', { limit: 'TARSU', destination: 'LTAN' }] }], ['u']);
  const L = lookupsOf(world, { directory: ALL, trackStore: trackStoreOf(t7), airspaces: airspacesOf({ at }), fed: [t7] });
  const ap = L.routes('AP', 'b');
  assert.deepEqual(ap.slice(0, 3).map(r => r.to), ['LC', 'LC', 'PAR'], 'the file\'s routes first');
  assert.deepEqual(ap.at(-1), { from: 'AP', to: 'CTR', flow: 'outbound', frequency: 'contact', released: true, controlAt: 'CHECK_IN' });
  assert.deepEqual(L.routes('AP', 'u'), INCIRLIK.transfersFrom('AP'), 'no track: no receiver between Facilities');
  const classG = lookupsOf(world, { directory: ALL, trackStore: trackStoreOf(t7), fed: [t7],
    airspaces: airspacesOf({ at: ({ lon }) => (lon >= eastOf ? null : rapcon) }) });
  assert.deepEqual(classG.routes('AP', 'b'), INCIRLIK.transfersFrom('AP'), 'Class G east of RAPCON: no area, no receiver (Task 16)');
});

test('routes: flow inbound when the destination the caller read (world-reads.js destinationFieldOf) is the receiver\'s', () => {
  // A westbound Center flight into the Incirlik RAPCON, bound for LTAG.
  const t7 = { id: 7, category: 1, coalition: 2, lat: 37, lon: 36, alt: 10000 * 0.3048, course: 270, groundSpeed: 250 * KT };
  const rapcon = { airspaceId: 'R', name: 'R', positionIds: ['AP', 'PAR'], airspaceClass: null };
  const centre = { airspaceId: 'C', name: 'C', positionIds: ['CTR'], airspaceClass: null };
  const airspaces = airspacesOf({ at: ({ lon }) => (lon <= 35.8 ? rapcon : centre) });
  const L = lookupsOf(worldWith(['b', { track: 7 }]), { directory: ALL, trackStore: trackStoreOf(t7), airspaces, fed: [t7] });
  const flows = (destination) => L.routes('CTR', 'b', destination).map(r => [r.to, r.flow]);
  assert.deepEqual(flows('LTAG'), [['AP', 'inbound']], 'bound for the receiver\'s field');
  assert.deepEqual(flows('LTAN'), [['AP', 'outbound']]);
  assert.deepEqual(flows(null), [['AP', 'outbound']], 'unknown destination');
  assert.deepEqual(L.routes('CTR', 'b').map(r => r.flow), ['outbound'], 'no destination given');
});

test('routes inside a Facility of sectors: the controller\'s own are looked past, the cleared climb is looked along', () => {
  const center = read('center').config;
  const sectors = ['A', 'B', 'C', 'D'];
  const each = (v) => Object.fromEntries(sectors.map(p => [p, v]));
  const D = createDirectory([{ config: { ...center, positions: sectors, positionRoles: each('CTR'), sections: each(center.sections.CTR),
    create: sectors, outbound: each(center.outbound.CTR), inbound: each(center.inbound.CTR), consolidation: {}, positionClasses: each('CIVIL_ATC'),
    positionLetters: { A: 'A', B: 'B', C: 'C', D: 'D' }, positionRadars: each([]), positionServices: each([]) } }]);
  const stores = storesOf(D);
  stores.get('CENTER').setSignedOnPositions('u1', 'U1', ['A', 'B']);
  const area = (pos) => ({ airspaceId: pos, name: pos, positionIds: [pos], airspaceClass: null });
  const at = ({ lon, altFt }) => area(lon < 30 ? 'A' : lon < 30.2 ? 'B' : altFt <= 32500 ? 'C' : 'D');
  const routesAt = (lon, alt, from) => {
    const t7 = { id: 7, category: 1, coalition: 2, lat: 37, lon, alt: 30000 * 0.3048, course: 90, groundSpeed: 480 * KT, verticalSpeed: 0 };
    const world = worldWith(['b', { track: 7 }]);
    world.flights.b.facts.vertical.values = { ...world.flights.b.facts.vertical.values, ...alt };
    return lookupsOf(world, { directory: D, positionStores: stores, trackStore: trackStoreOf(t7), airspaces: airspacesOf({ at }), fed: [t7] })
      .routes(from, 'b').map(r => r.to);
  };
  assert.deepEqual(routesAt(29.9, { alt: 300 }, 'A'), ['C']);
  assert.deepEqual(routesAt(30.1, { alt: 300 }, 'A'), ['B'], 'already in the own next sector');
  assert.deepEqual(routesAt(29.9, { alt: 360 }, 'A'), ['D'], 'cleared to FL360');
  assert.deepEqual(routesAt(29.9, { lo: 280, hi: 310 }, 'A'), ['C'], 'in its block');
  assert.deepEqual(routesAt(29.9, { lo: 340, hi: 360 }, 'A'), ['D'], 'below its block');
});

test('isSharedCode: us-special-codes.js SHARED_CODES (world-reads.js codeHeldBy reads it; Q35)', () => {
  const L = lookupsOf();
  for (const shared of ['1200', '4000', '4500']) assert.equal(L.isSharedCode(shared), true, shared);
  for (const own of ['4621', '4401']) assert.equal(L.isSharedCode(own), false, own);
});

test('deps are required (a programming error, not a default)', () => {
  assert.throws(() => createLookups({}), /createLookups: /);
  assert.throws(() => createStaffing({}), /createStaffing: /);
});

test('the shipped ladder: whoever is alone at Incirlik has the filed plans (CD) and gives CD back when it is staffed; nobody covers OPS', () => {
  const shipped = createDirectory([{ config: JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../config/efsp-facility-incirlik.json'), 'utf8')) }]);
  assert.equal(createPlanRouting(shipped).routeField('LTAG').positionId, 'CD');
  for (const alone of ['GC', 'LC', 'AP']) {
    const positionStores = storesOf(shipped);
    const store = positionStores.get('INCIRLIK');
    const staffing = createStaffing({ directory: shipped, positionStores });
    store.setSignedOnPositions('u1', 'U1', [alone]);
    assert.ok(staffing.hatsOf('u1').includes('CD'), alone);
    assert.ok(!staffing.hatsOf('u1').includes('OPS'), `${alone}: OPS works no strips, the Center has the areas`);
    store.setSignedOnPositions('u2', 'U2', ['CD']);
    assert.ok(!staffing.hatsOf('u1').includes('CD'), `${alone}: CD came`);
  }
});
