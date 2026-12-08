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
const { PositionStore } = require('../src/efsp/position-store.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { newFlight, newPlace } = require('../src/flight/record.js');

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
const airspacesOf = ({ at = () => null, inside = () => false } = {}) => ({
  jurisdictionAt: at, jurisdictionAreas: () => [], isInsideJurisdictionOf: inside,
});
const viewOf = (directory, airspaces) => createTrackView({ directory, missionData: () => ({ airports: [] }),
  pointIndex: () => null, airspaces, phaseConfig: { minGroundSpeedKt: 50, minAglFt: 200 },
  transponders: { transponderOf: () => null }, convergenceAt: () => 0, now: () => 0 });
const INDEX = { navPoints: new Map([['TARSU', { lat: 37.1, lon: 35.6 }]]), airports: new Map([['LTAG', THR05]]),
  routeFixes: new Map([['KEMER', { lat: 37.3, lon: 35.9 }]]) };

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
  assert.equal(L.mayCreate('OPS'), true);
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
  assert.deepEqual(staffing.hatsOf('u2'), ['AP', 'LC', 'PAR']);
  assert.deepEqual(staffing.hatsOf('nobody'), []);
  assert.deepEqual(staffing.hatsOf(null), []);
});

test('hatsOf across Facilities, sorted', () => {
  const stores = storesOf(ALL);
  stores.get('INCIRLIK').setSignedOnPositions('u1', 'U1', ['PAR']);
  stores.get('CENTER').setSignedOnPositions('u1', 'U1', ['CTR']);
  const staffing = createStaffing({ directory: ALL, positionStores: stores });
  assert.deepEqual(staffing.hatsOf('u1'), ['CTR', 'PAR']);
  assert.equal(staffing.staffed('CTR'), true);
  assert.equal(staffing.staffed('KONYA_LC'), false);
});

test('releaseSwitch reads the world\'s place fact; no such place is null', () => {
  const world = emptyWorld();
  world.places['LTAG/05'] = newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', facts: ['releaseSwitch'] });
  assert.equal(lookupsOf(world).releaseSwitch('LTAG/05'), 'AUTO');
  world.places['LTAG/05'] = { ...world.places['LTAG/05'], facts: { releaseSwitch: { state: 'REQUIRED', values: {}, version: 1 } } };
  assert.equal(lookupsOf(world).releaseSwitch('LTAG/05'), 'REQUIRED');
  assert.equal(lookupsOf(world).releaseSwitch('LTAG/23'), null);
  assert.equal(lookupsOf(world).releaseSwitch(undefined), null);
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

test('departureField: the surface end\'s field on the ground, then departedFrom, then the plan\'s directory field (Q26)', () => {
  const world = worldWith(
    ['g', { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/23' }] }],
    ['a', { surface: ['AIRBORNE', { departedFrom: 'LTAG' }] }],
    ['p', { surface: ['PARKED', {}] }],
    ['q', { surface: ['PARKED', {}] }],
    ['n', { surface: ['PARKED', {}] }],
  );
  const filed = { p: { departure: 'LTAG', destination: 'LTAC' }, q: { departure: 'LFPG', destination: 'LTAG' } };
  const L = lookupsOf(world, { filedPlanOf: (id) => filed[id] ?? null });
  assert.equal(L.departureField('g'), 'LTAG');
  assert.equal(L.departureField('a'), 'LTAG');
  assert.equal(L.departureField('p'), 'LTAG', 'the filed departure aerodrome, a directory field');
  assert.equal(L.departureField('q'), null, 'a filed aerodrome that is no directory field');
  assert.equal(L.departureField('n'), null, 'no plan, no end');
  assert.equal(L.departureField('f9'), null, 'unknown flight');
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

test('inAirspace: the Position owns the area at the bound track\'s point, never by the fallback (IN_AIRSPACE; Q30, R2 M8)', () => {
  const t7 = { id: 7, category: 1, lat: 37, lon: 35.5, alt: 3048, course: 90, groundSpeed: 100 };
  const asked = [];
  const rapcon = { airspaceId: 'R', name: 'R', facilityId: 'INCIRLIK', positionIds: ['AP'], airspaceClass: null, fallback: false };
  const airspaces = airspacesOf({ at: (p) => { asked.push(p); return rapcon; } });
  const world = worldWith(['b', { track: 7 }], ['u']);
  const L = lookupsOf(world, { trackStore: trackStoreOf(t7), airspaces, fed: [t7] });
  assert.equal(L.inAirspace('b', 'AP'), true);
  assert.equal(L.inAirspace('b', 'LC'), false);
  assert.deepEqual(asked[0], { lat: 37, lon: 35.5, altFt: 10000 });
  assert.equal(L.inAirspace('u', 'AP'), false, 'no track proves nothing');
  assert.equal(L.inAirspace('f9', 'AP'), false);
  // outside every area the store answers the fallback Facility's owners: that is no area (Q30)
  const fallback = airspacesOf({ at: () => ({ ...rapcon, airspaceId: null, fallback: true }), inside: () => true });
  assert.equal(lookupsOf(world, { trackStore: trackStoreOf(t7), airspaces: fallback, fed: [t7] }).inAirspace('b', 'AP'), false);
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

test('routes(from, flightId): the file\'s transfers, plus the cross-Facility ones by the next airspace (Task 7, Q30)', () => {
  assert.deepEqual(lookupsOf().routes('CD'), [{ from: 'CD', to: 'GC', flow: 'outbound' }]);
  assert.deepEqual(lookupsOf().routes('X'), []);
  // An eastbound track from Incirlik at FL200; the Center's area starts 10 NM east.
  const t7 = { id: 7, category: 1, coalition: 2, lat: 37, lon: 35.42, alt: 20000 * 0.3048, course: 90, groundSpeed: 250 * KT };
  const eastOf = 35.42 + 10 / (60 * Math.cos(37 * Math.PI / 180));
  const centre = { airspaceId: 'LTAA', name: 'LTAA', facilityId: 'CENTER', positionIds: ['CTR'], airspaceClass: null, fallback: false };
  const rapcon = { airspaceId: 'R', name: 'R', facilityId: 'INCIRLIK', positionIds: ['AP', 'PAR'], airspaceClass: null, fallback: false };
  const at = ({ lon }) => (lon >= eastOf ? centre : rapcon);
  const world = worldWith(['b', { track: 7, clearance: ['CLEARED', { limit: 'TARSU', destination: 'LTAN' }] }], ['u']);
  const L = lookupsOf(world, { directory: ALL, trackStore: trackStoreOf(t7), airspaces: airspacesOf({ at }), fed: [t7] });
  const ap = L.routes('AP', 'b');
  assert.deepEqual(ap.slice(0, 3).map(r => r.to), ['LC', 'LC', 'PAR'], 'the file\'s routes first');
  assert.deepEqual(ap.at(-1), { from: 'AP', to: 'CTR', flow: 'outbound', frequency: 'contact', released: true, controlAt: 'CHECK_IN' });
  assert.deepEqual(L.routes('AP', 'u'), INCIRLIK.transfersFrom('AP'), 'no track: no receiver between Facilities');
  const fallbackOnly = lookupsOf(world, { directory: ALL, trackStore: trackStoreOf(t7), fed: [t7],
    airspaces: airspacesOf({ at: () => ({ ...centre, airspaceId: null, fallback: true }) }) });
  assert.deepEqual(fallbackOnly.routes('AP', 'b'), INCIRLIK.transfersFrom('AP'), 'a fallback answer is no area (Q30)');
});

test('routes: flow inbound when the destination (the clearance limit if a field, else its destination) is the receiver\'s', () => {
  // A westbound Center flight into the Incirlik RAPCON, bound for LTAG.
  const t7 = { id: 7, category: 1, coalition: 2, lat: 37, lon: 36, alt: 10000 * 0.3048, course: 270, groundSpeed: 250 * KT };
  const rapcon = { airspaceId: 'R', name: 'R', facilityId: 'INCIRLIK', positionIds: ['AP', 'PAR'], airspaceClass: null, fallback: false };
  const centre = { airspaceId: 'C', name: 'C', facilityId: 'CENTER', positionIds: ['CTR'], airspaceClass: null, fallback: false };
  const airspaces = airspacesOf({ at: ({ lon }) => (lon <= 35.8 ? rapcon : centre) });
  const flows = (clearance) => lookupsOf(worldWith(['b', { track: 7, clearance }]), { directory: ALL, trackStore: trackStoreOf(t7), airspaces,
    fed: [t7] })
    .routes('CTR', 'b').map(r => [r.to, r.flow]);
  assert.deepEqual(flows(['CLEARED', { limit: 'LTAG', destination: 'LTAN' }]), [['AP', 'inbound']], 'the limit is a field');
  assert.deepEqual(flows(['CLEARED', { limit: 'TARSU', destination: 'LTAG' }]), [['AP', 'inbound']], 'a fix limit: the destination');
  assert.deepEqual(flows(['CLEARED', { limit: null, destination: 'LTAN' }]), [['AP', 'outbound']]);
  assert.deepEqual(flows(['NONE', {}]), [['AP', 'outbound']], 'unknown destination');
});

test('codeHeldBy: the ACTIVE flight whose bound code (clearance code, else beacon) it is; shared codes are nobody\'s (Q35)', () => {
  const world = worldWith(
    ['f1', { clearance: ['CLEARED', { asFiled: true, code: '4621' }] }],
    ['f2', { beacon: '5123' }],
    ['f3', { beacon: '6001', life: { state: 'ENDED', reason: 'DROPPED' } }],
    ['f4', { beacon: '1111', clearance: ['CLEARED', { asFiled: true, code: '2222' }] }],
    ['f5', { beacon: '1200' }],
    ['f6', { clearance: ['CLEARED', { asFiled: true, code: '4000' }] }],
    ['f7', { beacon: '4500' }],
    ['f8', { beacon: '4401' }],
  );
  const L = lookupsOf(world);
  assert.equal(L.codeHeldBy('4621'), 'f1');
  assert.equal(L.codeHeldBy('5123'), 'f2');
  assert.equal(L.codeHeldBy('6001'), null, 'an ENDED flight holds no code');
  assert.equal(L.codeHeldBy('2222'), 'f4', 'the clearance\'s code binds');
  assert.equal(L.codeHeldBy('1111'), null, 'the beacon it replaced is free');
  assert.equal(L.codeHeldBy('1200'), null, 'shared (us-special-codes.js)');
  assert.equal(L.codeHeldBy('4000'), null, 'shared');
  assert.equal(L.codeHeldBy('4500'), null, 'non-discrete xx00');
  assert.equal(L.codeHeldBy('4401'), 'f8', 'a special code that is not shared is held like any');
  assert.equal(L.codeHeldBy('7777'), null);
  assert.equal(L.codeHeldBy(undefined), null);
});

test('deps are required (a programming error, not a default)', () => {
  assert.throws(() => createLookups({}), /createLookups: /);
  assert.throws(() => createStaffing({}), /createStaffing: /);
});
