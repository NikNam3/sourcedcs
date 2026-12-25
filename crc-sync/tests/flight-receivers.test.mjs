// Receivers between Facilities (STATE-MODEL-PLAN-S2 Task 7, S2; docs/wip/DES-STATE-MODEL.md §6.4 "the owner of the
// next airspace"; 2-1-15 c; questions.md Q30, Q31). The flight is projected along its course in 1 NM steps up to
// 60 NM; the owners of the first area outside the sender's Facility's own areas that hold a step point, each with an
// `inbound` half, are the candidates. The halves come from the facility fixtures (Task 3) or, where a row needs other
// values, from stubs.
import { test } from 'node:test';
import { fixtureCtx, fixtureLookups } from './helpers/flight-lookups.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { crossFacilityRoutes, nextOwners, noRouteBecause, PROJECT_NM } = require('../src/flight/receivers.js');
const control = require('../src/flight/facts/control.js');
const { pickRoute } = require('../src/flight/route-pick.js');
const { createDirectory } = require('../src/facility/directory.js');

const FIXTURES = path.join(import.meta.dirname, 'fixtures/facility-s2');
const directory = createDirectory(fs.readdirSync(FIXTURES).filter(f => f.endsWith('.json'))
  .map(f => ({ config: JSON.parse(fs.readFileSync(path.join(FIXTURES, f), 'utf8')) })));
const halves = { outboundOf: directory.outboundOf, inboundOf: directory.inboundOf };
/** A Facility's fields from the fixture directory (the receiver Facility's, for `flow`). */
const fieldsOfFacility = (facilityId) => directory.fieldIds().filter(f => directory.fieldsOf(directory.positionsOf(facilityId)[0] ?? '').includes(f));

// Incirlik's threshold area; one degree of longitude at 37° N is 60 · cos 37° ≈ 47.92 NM.
const LAT = 37.0;
const LON = 35.42;
const NM_PER_LON_DEG = 60 * Math.cos(LAT * Math.PI / 180);
const lonAt = (nm) => LON + nm / NM_PER_LON_DEG;
/** An eastbound track at FL200 from Incirlik. */
const EAST = Object.freeze({ lat: LAT, lon: LON, altFt: 20000, courseDeg: 90 });

/** An area from `fromNm` to `toNm` east of the start, ±0.5° of latitude, every altitude. */
const box = (fromNm, toNm, facilityId, ownerPositionIds) => ({ lo: lonAt(fromNm), hi: lonAt(toNm), facilityId, ownerPositionIds });
/** The `areas` reader over boxes: every box holding the point, in list order. */
const areasOf = (...boxes) => ({
  areaAt: ({ lat, lon }) => boxes.filter(b => Math.abs(lat - LAT) <= 0.5 && lon >= b.lo && lon <= b.hi)
    .map(({ facilityId, ownerPositionIds }) => ({ facilityId, ownerPositionIds: [...ownerPositionIds] })),
});
const RAPCON = box(-20, 18, 'INCIRLIK', ['AP', 'PAR']);
const CENTER = box(18, 200, 'CENTER', ['CTR']);

const routesFrom = (over = {}) => crossFacilityRoutes({ from: 'AP', fromFacility: 'INCIRLIK', track: EAST,
  areas: areasOf(RAPCON, CENTER), ...halves, destinationField: null, fieldsOfFacility, ...over });

test('projects into the Center (S2; 2-1-15 c)', () => {
  assert.equal(PROJECT_NM, 60);
  assert.deepEqual(routesFrom(), [
    { from: 'AP', to: 'CTR', flow: 'outbound', frequency: 'contact', released: true, controlAt: 'CHECK_IN' },
  ]);
});

test('the sender\'s half gives frequency and released, the receiver\'s half controlAt (2-1-15 c; S2)', () => {
  const routes = routesFrom({
    outboundOf: (p) => (p === 'AP' ? { released: false, frequency: 'monitor' } : null),
    inboundOf: (p) => (p === 'CTR' ? { controlAt: { atFix: 'TARSU' } } : null),
  });
  assert.deepEqual(routes, [
    { from: 'AP', to: 'CTR', flow: 'outbound', frequency: 'monitor', released: false, controlAt: { atFix: 'TARSU' } },
  ]);
  routes[0].controlAt.atFix = 'X';
  assert.deepEqual(routesFrom()[0].controlAt, 'CHECK_IN');
});

test('no track, no receiver (S2)', () => {
  assert.deepEqual(routesFrom({ track: null }), []);
  assert.deepEqual(routesFrom({ track: undefined }), []);
  assert.deepEqual(routesFrom({ track: { ...EAST, courseDeg: null } }), []);
  assert.deepEqual(routesFrom({ track: { ...EAST, lat: null } }), []);
  assert.deepEqual(routesFrom({ track: { ...EAST, lon: Number.NaN } }), []);
});

test('no area along the course, no receiver (S2: Class G or nothing is nobody)', () => {
  assert.deepEqual(routesFrom({ areas: areasOf(RAPCON) }), []);
  assert.deepEqual(routesFrom({ areas: areasOf() }), []);
  assert.deepEqual(routesFrom({ track: { ...EAST, courseDeg: 270 }, areas: areasOf(RAPCON, CENTER) }), []);
});

test('two owners → two routes; the controller names one, never a first match (S2; DES §2)', () => {
  const inbound = { CTR: { controlAt: 'CHECK_IN' }, CTR_HI: { controlAt: 'IN_AIRSPACE' } };
  const over = { inboundOf: (p) => inbound[p] ?? null, areas: areasOf(RAPCON, box(18, 200, 'CENTER', ['CTR', 'CTR_HI'])) };
  const routes = routesFrom(over);
  assert.deepEqual(routes.map(r => [r.to, r.controlAt]), [['CTR', 'CHECK_IN'], ['CTR_HI', 'IN_AIRSPACE']]);
  const lookups = fixtureLookups({ routes: (from, flightId) => (from === 'AP' && flightId === 'f1' ? routesFrom(over) : []) });
  const flight = { id: 'f1', facts: {} };
  assert.equal(pickRoute({ from: 'AP', to: 'CTR', flight }, { lookups }).route.to, 'CTR');
  assert.equal(pickRoute({ from: 'AP', to: 'CTR_HI', flight }, { lookups }).route.to, 'CTR_HI');
  // Two areas of other Facilities at the same step point: the owners of both (no first match).
  const both = routesFrom({ inboundOf: (p) => inbound[p] ?? null,
    areas: areasOf(RAPCON, box(18, 200, 'CENTER', ['CTR']), box(18, 200, 'CENTER_HI', ['CTR_HI'])) });
  assert.deepEqual(both.map(r => r.to), ['CTR', 'CTR_HI']);
});

test('only owners with an inbound half are candidates; none → no receiver (Q30)', () => {
  const further = box(40, 200, 'CENTER', ['CTR']);
  const konya = box(18, 40, 'KONYA', ['KONYA_PAR', 'KONYA_AP']);
  assert.deepEqual(routesFrom({ areas: areasOf(RAPCON, konya, further) }).map(r => r.to), ['KONYA_AP']);
  const noHalf = box(18, 39, 'KONYA', ['KONYA_PAR', 'KONYA_LC']);
  assert.deepEqual(routesFrom({ areas: areasOf(RAPCON, noHalf, further) }), [], 'the next airspace is Konya\'s; nobody further on');
});

test('a sender without an outbound half has no receiver between Facilities (Q30)', () => {
  assert.deepEqual(routesFrom({ from: 'LC' }), []);
  assert.deepEqual(routesFrom({ from: 'NOBODY' }), []);
});

test('own areas are skipped (S2; Q30: any area of the sender\'s Facility)', () => {
  const ownAhead = box(5, 10, 'INCIRLIK', ['LC', 'GC']);
  assert.deepEqual(routesFrom({ areas: areasOf(RAPCON, ownAhead, CENTER) }).map(r => r.to), ['CTR']);
  // The step point at the track itself counts: a flight already inside the Center's area.
  assert.deepEqual(routesFrom({ track: { ...EAST, lon: lonAt(30) } }).map(r => r.to), ['CTR']);
});

test('beyond 60 NM nothing (S2, local)', () => {
  assert.deepEqual(routesFrom({ areas: areasOf(box(59.5, 200, 'CENTER', ['CTR'])) }).map(r => r.to), ['CTR']);
  assert.deepEqual(routesFrom({ areas: areasOf(box(61, 200, 'CENTER', ['CTR'])) }), []);
});

test('the projection follows the course: northbound finds the area to the north (S2)', () => {
  const north = { areaAt: ({ lat }) => (lat >= LAT + 20 / 60 ? [{ facilityId: 'CENTER', ownerPositionIds: ['CTR'] }] : []) };
  assert.deepEqual(routesFrom({ track: { ...EAST, courseDeg: 0 }, areas: north }).map(r => r.to), ['CTR']);
  assert.deepEqual(routesFrom({ track: { ...EAST, courseDeg: 180 }, areas: north }), []);
});

test('the areas reader is asked at the track\'s altitude (S2)', () => {
  const asked = new Set();
  routesFrom({ areas: { areaAt: (p) => { asked.add(p.altFt); return []; } } });
  assert.deepEqual([...asked], [20000]);
});

test('route-pick asks the routes of the flight it picks for (Task 7)', () => {
  const asked = [];
  const lookups = fixtureLookups({ routes: (from, flightId) => { asked.push([from, flightId]); return []; } });
  pickRoute({ from: 'AP', to: 'CTR', flight: { id: 'f7', facts: {} } }, { lookups });
  pickRoute({ from: 'AP', to: 'CTR' }, { lookups });
  assert.deepEqual(asked, [['AP', 'f7'], ['AP', undefined]]);
});

test('flow: inbound when the destination is one of the receiving Facility\'s fields, else outbound (DES §6.4)', () => {
  // The Center hands a flight westbound toward Incirlik's RAPCON to AP.
  const west = { lat: LAT, lon: lonAt(40), altFt: 15000, courseDeg: 270 };
  const center = { from: 'CTR', fromFacility: 'CENTER', track: west, areas: areasOf(RAPCON, CENTER) };
  assert.deepEqual(fieldsOfFacility('INCIRLIK'), ['LTAG']);
  assert.deepEqual(routesFrom({ ...center, destinationField: 'LTAG' }),
    [{ from: 'CTR', to: 'AP', flow: 'inbound', frequency: 'contact', released: true, controlAt: 'CHECK_IN' }],
    'Center → AP for an LTAG arrival');
  assert.deepEqual(routesFrom({ ...center, destinationField: 'LTAN' }).map(r => r.flow), ['outbound'], 'an overflight to Konya');
  assert.deepEqual(routesFrom({ ...center, destinationField: null }).map(r => r.flow), ['outbound'], 'destination unknown');
});

test('nextOwners along a bent route names the Center on the route, not the one straight ahead', () => {
  const incirliks = (area) => area.facilityId === 'INCIRLIK';
  const north = { lo: lonAt(-10), hi: lonAt(10), facilityId: 'NORTH', ownerPositionIds: ['N_CTR'] };
  const areas = { areaAt: ({ lat, lon }) => (lat > LAT + 0.3 ? [north] : areasOf(RAPCON, CENTER).areaAt({ lat, lon }))
    .map(({ facilityId, ownerPositionIds }) => ({ facilityId, ownerPositionIds })) };
  assert.deepEqual(nextOwners([0, 10, 20, 30].map(nm => ({ lat: LAT, lon: lonAt(nm), altFt: 20000 })), incirliks, areas),
    [{ to: 'CTR', facilityId: 'CENTER' }], 'straight ahead');
  const bent = [[0, 0], [5, 0], [5, 0.2], [5, 0.4], [30, 0.4]].map(([nm, dLat]) => ({ lat: LAT + dLat, lon: lonAt(nm), altFt: 20000 }));
  assert.deepEqual(nextOwners(bent, incirliks, areas), [{ to: 'N_CTR', facilityId: 'NORTH' }]);
});

// One Facility whose Positions hand to each other by the airspace (Ankara's sectors): A, B, C from west to east, and D over C
// from FL325 up.
const SECTORS = {
  areaAt({ lon, altFt }) {
    const pos = lon < lonAt(20) ? 'A' : lon < lonAt(40) ? 'B' : altFt <= 32500 ? 'C' : 'D';
    return [{ facilityId: 'ACC', ownerPositionIds: [pos] }];
  },
};
const HALF = { outboundOf: () => ({ released: true, frequency: 'contact' }), inboundOf: () => ({ controlAt: 'CHECK_IN' }) };
const sectorTo = (from, over = {}) => crossFacilityRoutes({ from, fromFacility: 'ACC', track: { ...EAST, altFt: 30000, groundSpeedKt: 480, verticalFpm: 0 },
  areas: SECTORS, ...HALF, fieldsOfFacility, ...over }).map(r => r.to);

test('inside one Facility the next sector is the receiver, whoever of the same controller\'s lies between is looked past', () => {
  assert.deepEqual(sectorTo('A'), ['B']);
  assert.deepEqual(sectorTo('A', { hats: ['A', 'B'] }), ['C']);
  assert.deepEqual(sectorTo('A', { hats: ['A', 'B', 'C', 'D'] }), []);
});

test('a flight already in another sector of the same controller goes there first', () => {
  const inB = { ...EAST, altFt: 30000, lon: lonAt(25) };
  assert.deepEqual(sectorTo('A', { hats: ['A', 'B'], track: inB }), ['B']);
  assert.deepEqual(sectorTo('B', { hats: ['A', 'B'], track: inB }), ['C']);
});

test('the climb leads into the upper layer before the flight is there, a level flight stays under it', () => {
  const inC = { ...EAST, lon: lonAt(41), altFt: 30000, groundSpeedKt: 480, verticalFpm: 0 };
  assert.deepEqual(sectorTo('C', { track: inC, clearedFt: 36000 }), ['D']);
  assert.deepEqual(sectorTo('C', { track: inC, clearedFt: 30000 }), []);
  assert.deepEqual(sectorTo('C', { track: inC }), []);
  assert.deepEqual(sectorTo('D', { track: { ...inC, altFt: 36000 }, clearedFt: 30000 }), ['C']);
});

test('level on the dividing level one sector has it, all along the way', () => {
  const onIt = { ...EAST, lon: lonAt(41), altFt: 32500, groundSpeedKt: 480, verticalFpm: 0 };
  assert.deepEqual(sectorTo('C', { track: onIt, clearedFt: 32500 }), []);
  assert.deepEqual(sectorTo('D', { track: onIt, clearedFt: 32500 }), ['C']);
});

test('an own sector of another Facility is still a receiver: an approach is no part of a combination', () => {
  assert.deepEqual(routesFrom({ hats: ['AP', 'CTR'] }).map(r => r.to), ['CTR']);
});

test('why there is no route: still too far, or another airspace first; nothing to say otherwise', () => {
  const why = (to, areas, over = {}) => noRouteBecause({ from: 'AP', fromFacility: 'INCIRLIK', track: EAST, areas, ...halves, ...over }, to);
  assert.deepEqual(why('CTR', areasOf(box(-20, 74.5, 'INCIRLIK', ['AP', 'PAR']), box(74.5, 200, 'CENTER', ['CTR']))), { to: ['CTR'], nm: 75 });
  assert.equal(why('CTR', areasOf(RAPCON, CENTER)), null, 'within reach: there is a route');
  assert.equal(why('CTR', areasOf(RAPCON)), null, 'nobody ahead');
  assert.equal(why('CTR', areasOf(RAPCON, CENTER), { track: null }), null, 'no track');
  assert.equal(why('GC', areasOf(RAPCON, CENTER)), null, 'the airspace hands nothing to a ground control');
});

test('the refused offer says it', () => {
  const offerTo = (next) => control.transitions.offer({ state: 'HELD', values: { holder: 'AP' } }, { to: 'LC' },
    fixtureCtx({ hat: 'AP', lookups: fixtureLookups({ routes: () => [], noRouteWhy: () => next }) }));
  assert.deepEqual(offerTo({ to: ['LC'], nm: 63 }), { refusal: 'TOO_FAR_AHEAD', detail: 'LC is 63 NM ahead, offered from 60 NM' });
  assert.deepEqual(offerTo({ to: ['CTR'], nm: 20 }), { refusal: 'OTHER_AIRSPACE_NEXT', detail: 'CTR, 20 NM ahead' });
  assert.equal(offerTo(null).refusal, 'NO_ROUTE');
});
