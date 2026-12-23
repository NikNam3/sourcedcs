// The Center takes an empty approach's airspace (H284; src/flight-runtime/approach-cover.js): the Center whose area cuts
// the approach's out works the approach's routes, gives its release and has its airspace while nobody holds approach;
// never the tower's, Ground's or Delivery's work. Over the fixture Facilities (Incirlik, the Center) and a real
// position store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createApproachCover } = require('../src/flight-runtime/approach-cover.js');
const { createAreas } = require('../src/airspace/areas.js');
const { createLookups } = require('../src/flight-runtime/lookups.js');
const { createStaffing } = require('../src/flight-runtime/staffing.js');
const { createTrackView } = require('../src/flight-runtime/track-view.js');
const { createDirectory } = require('../src/facility/directory.js');
const { PositionStore } = require('../src/positions/position-store.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { newFlight } = require('../src/flight/record.js');

const FIXTURES = path.join(import.meta.dirname, 'fixtures/facility-s2');
const read = (name) => ({ config: JSON.parse(fs.readFileSync(path.join(FIXTURES, `efsp-facility-${name}.json`), 'utf8')) });
const DIRECTORY = createDirectory([read('center'), read('incirlik')]);

const box = (s, w, n, e) => ({ source: 'POLYGON', points: [[s, w], [n, w], [n, e], [s, e]] });
const area = (airspaceId, ownerPositionIds, excludes = []) => ({ airspaceId, kind: 'JURISDICTION', ownerPositionIds, excludes, geometry: box(36, 35, 38, 36) });
const TOWER = area('CTR-AREA', ['LC', 'GC']);
const APPROACH = area('RAPCON', ['AP', 'PAR'], ['CTR-AREA']);
const CENTER = area('FIR-LOW', ['CTR'], ['RAPCON', 'CTR-AREA']);
const AREAS = [TOWER, APPROACH, CENTER];

/** The position stores with `signedOn` Positions held (each by its own controller). */
function storesWith(...signedOn) {
  const stores = new Map(DIRECTORY.facilityIds().map((f) => {
    const positions = DIRECTORY.positionsOf(f);
    return [f, new PositionStore(positions, { consolidation: Object.fromEntries(positions.map(p => [p, DIRECTORY.consolidationOf(p)])) })];
  }));
  for (const p of signedOn) stores.get(DIRECTORY.facilityOf(p)).setSignedOnPositions(`u-${p}`, p, [p]);
  return stores;
}

/** The airspace reader's ownersAround over `areas` (src/airspace/areas.js, the one reader of the SOT's areas). */
function readerOf(areas) {
  const theater = 'Syria';
  return createAreas({ definitions: { of: () => new Map(areas.map(x => [x.airspaceId, x])), known: () => ({ state: 'OK' }), count: () => areas.length },
    bookings: { all: () => [], known: () => ({ state: 'OK' }) }, theater: () => theater, now: () => 0, groundFt: () => 0 });
}

function coverWith(signedOn, areas = AREAS) {
  const staffing = createStaffing({ directory: DIRECTORY, positionStores: storesWith(...signedOn) });
  return createApproachCover({ directory: DIRECTORY, airspaces: readerOf(areas), staffed: staffing.staffed });
}

/** The lookups over the fixtures with `signedOn` held; the point (36.5, 35.5) is in RAPCON. */
function lookupsWith(signedOn, world = emptyWorld()) {
  const inRapcon = { airspaceId: 'RAPCON', positionIds: ['AP', 'PAR'], airspaceClass: null };
  const airspaces = { ...readerOf(AREAS), jurisdictionAt: () => inRapcon, inSurfaceArea: () => null };
  const trackView = createTrackView({ directory: DIRECTORY, missionData: () => ({ airports: [] }), pointIndex: () => null,
    airspaces, phaseConfig: { minGroundSpeedKt: 50, minAglFt: 200 }, transponders: { transponderOf: () => null },
    convergenceAt: () => 0, pressureAltFt: () => null, now: () => 0 });
  const track = { id: 7, lat: 36.5, lon: 35.5, altFt: 6000, speedMs: 120, heading: 90 };
  trackView.trackOf(track);
  return createLookups({ directory: DIRECTORY, positionStores: storesWith(...signedOn), trackStore: { get: (id) => (String(id) === '7' ? track : null) },
    trackView, airspaces, pointIndex: () => null, planTargetOf: () => null, filedPlanOf: () => null })(world);
}

const worldWithTrack = () => {
  const world = emptyWorld();
  const f = newFlight({ id: 'f1', callsign: 'TEST1', rules: 'IFR', beacon: null, init: { surface: { airborne: true }, control: { holder: 'CTR' } } });
  f.bindings = { track: 7 };
  world.flights.f1 = f;
  return world;
};

test('an empty approach is covered by the Center whose area cuts its area out', () => {
  assert.deepEqual(coverWith(['LC']).coverOf('AP'), ['CTR']);
  assert.deepEqual(coverWith(['LC']).covered(), [{ approach: 'AP', centers: ['CTR'] }]);
});

test('a held approach is not covered, nor one whose areas no other Facility cuts out', () => {
  assert.deepEqual(coverWith(['AP']).coverOf('AP'), []);
  assert.deepEqual(coverWith(['LC'], [TOWER, APPROACH, area('FIR-LOW', ['CTR'], ['CTR-AREA'])]).coverOf('AP'), []);
  assert.deepEqual(coverWith(['LC'], []).coverOf('AP'), []);
});

test('never the tower\'s, Ground\'s or Delivery\'s work, though the Center\'s area cuts the tower\'s out too (H284)', () => {
  const cover = coverWith([]);
  for (const pos of ['LC', 'GC', 'CD', 'PAR', 'CTR']) assert.deepEqual(cover.coverOf(pos), [], pos);
});

test('while approach is empty the tower hands departures to the Center, on the approach route\'s terms', () => {
  const routes = lookupsWith(['LC']).routes('LC');
  const toApproach = routes.find(r => r.to === 'AP' && r.flow === 'outbound');
  const toCenter = routes.find(r => r.to === 'CTR' && r.flow === 'outbound');
  assert.deepEqual(toCenter, { ...toApproach, to: 'CTR' });
  assert.equal(toCenter.release, true);
  assert.equal(lookupsWith(['LC', 'AP']).routes('LC').some(r => r.to === 'CTR'), false, 'not while approach is held');
});

test('and the Center hands arrivals to the tower as approach would', () => {
  const routes = lookupsWith(['LC', 'CTR']).routes('CTR');
  const fromApproach = DIRECTORY.transfersFrom('AP').filter(r => r.to === 'LC');
  assert.ok(fromApproach.length > 0);
  for (const r of fromApproach) assert.ok(routes.some(x => x.from === 'CTR' && x.to === 'LC' && x.when === r.when && x.flow === r.flow), JSON.stringify(r));
  assert.equal(lookupsWith(['LC', 'CTR', 'AP']).routes('CTR').some(r => r.to === 'LC'), false);
});

test('the Center gives the release and has the approach\'s airspace while approach is empty', () => {
  const end = 'LTAG/05';
  assert.equal(DIRECTORY.releaseOwner(end), 'AP');
  assert.equal(lookupsWith(['LC', 'CTR']).releaseOwner(end), 'CTR');
  assert.equal(lookupsWith(['LC', 'AP']).releaseOwner(end), 'AP');
  assert.equal(lookupsWith(['LC', 'CTR'], worldWithTrack()).inAirspace('f1', 'CTR'), true);
  assert.equal(lookupsWith(['LC', 'CTR', 'AP'], worldWithTrack()).inAirspace('f1', 'CTR'), false);
});

test('the lookups factory exposes the cover: coverOf now, centersOf whether held or not (ADR 0191 §2: cover at post, re-route)', () => {
  const lookupsFor = (signedOn) => createLookups({ directory: DIRECTORY, positionStores: storesWith(...signedOn), trackStore: { get: () => null },
    trackView: { viewOf: () => null }, airspaces: readerOf(AREAS), pointIndex: () => null, planTargetOf: () => null, filedPlanOf: () => null });
  assert.deepEqual(lookupsFor(['LC']).cover.coverOf('AP'), ['CTR']);
  assert.deepEqual(lookupsFor(['LC', 'AP']).cover.coverOf('AP'), []);
  assert.deepEqual(lookupsFor(['LC', 'AP']).cover.centersOf('AP'), ['CTR']);
  assert.deepEqual(coverWith([]).centersOf('LC'), [], 'never a tower\'s');
});

test('an approach that reaches over the border into a second sector is covered by the one it lies in, not by both', () => {
  const box = (w, e) => ({ source: 'POLYGON', points: [[36, w], [38, w], [38, e], [36, e]] });
  const zone = (airspaceId, owner, geometry, excludes = []) => ({ airspaceId, kind: 'JURISDICTION', name: airspaceId, controllingPositionId: owner,
    ownerPositionIds: [owner], airspaceClass: 'E', vfrService: null, floor: null, ceiling: null, excludes, geometry });
  const sectors = (approach) => [zone('T-RAPCON', 'AP', approach), zone('T-WEST', 'W', box(33, 35), ['T-RAPCON']), zone('T-EAST', 'E', box(35, 37), ['T-RAPCON'])];
  const around = (approach) => readerOf(sectors(approach)).ownersAround('AP');
  assert.deepEqual(around({ source: 'CIRCLE', centre: { lat: 37, lon: 35.5 }, radiusNm: 40, cut: null }), ['E']);
  assert.deepEqual(around(box(34, 35.5)), ['W'], 'an outline by its middle');
});
