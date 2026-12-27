// Where a flight goes next, as the flight wire says it (src/flight-runtime/ahead-view.js), on two invented Centers either side of 30 east.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { inventedField } from './helpers/invented-approach.mjs';

const require = createRequire(import.meta.url);
const { createAheadView } = require('../src/flight-runtime/ahead-view.js');
const { fixesLeft } = require('../src/automation/way-ahead.js');
const { procedureFrom } = require('../src/flight/approach-procedure.js');

const FIXES = { HERE: { lat: 35, lon: 29 }, NEAR: { lat: 35, lon: 29.8 }, THERE: { lat: 35, lon: 31 }, SOUTH: { lat: 34, lon: 31 } };
const pointOf = (name) => FIXES[name] ?? null;
const factsOf = (route, holder = 'A_CTR', over = {}) => ({ control: { values: { holder } }, vertical: { state: 'ASSIGNED', values: { alt: 350, lo: null, hi: null } },
  lateral: { state: 'ROUTE', values: { route, fix: null, heading: null, hold: null, instruction: null }, ...over } });
const at = (lon, over = {}) => ({ lat: 35, lon, altFt: 35000, courseDeg: 90, groundSpeedKt: 480, verticalFpm: 0, airborne: true, flown: null, ...over });

const index = { navPoints: new Map(Object.entries(FIXES)), routeFixes: new Map(), published: new Map(), airports: new Map([['LCRA', { lat: 34.6, lon: 33 }]]) };
function viewOf(track, { filed = null, clock = { t: 0 }, procedure = null } = {}) {
  let asked = 0;
  const lookupsFor = () => ({ track: () => { asked += 1; return track; }, procedure: () => procedure, ownAreas: (pos) => (area) => area.ownerPositionIds.includes(pos) });
  lookupsFor.areas = { areaAt: ({ lon }) => [{ facilityId: 'X', ownerPositionIds: [lon < 30 ? 'A_CTR' : 'B_CTR'] }] };
  const view = createAheadView({ pointIndex: () => index, lookupsFor, filedOf: () => filed, endGeometry: (end) => (end === 'LCRA/28' ? { threshold: { lat: 35, lon: 33 } } : null), clock: { now: () => clock.t } });
  return { way: (flight) => view.aheadOf({ flights: { f1: flight } }, 'f1').way.map(p => p.name),
    ahead: (flight) => { const a = view.aheadOf({ flights: { f1: flight } }, 'f1'); return a && { fix: a.fix, position: a.position }; }, asked: () => asked };
}

test('a DCS aircraft: the fixes behind it by where it is; one before the route flies to its first', () => {
  const left = (lon, route = ['HERE', 'NEAR', 'THERE']) => fixesLeft(factsOf(route), at(lon), pointOf);
  assert.deepEqual(left(28.5), ['HERE', 'NEAR', 'THERE']);
  assert.deepEqual(left(29.4), ['NEAR', 'THERE']);
  assert.deepEqual(left(30.2), ['THERE']);
  assert.deepEqual(left(31.5), [], 'beyond its last fix');
  assert.deepEqual(left(29.4, ['THERE']), ['THERE'], 'one fix is ahead until somebody says otherwise');
});

test('a direct is ahead wherever the aircraft is; the filed route counts while nothing was cleared', () => {
  const direct = factsOf([], 'A_CTR', { state: 'DIRECT', values: { route: [], fix: 'SOUTH', heading: null, hold: null, instruction: null } });
  assert.deepEqual(fixesLeft(direct, at(29.4), pointOf), ['SOUTH']);
  assert.deepEqual(fixesLeft(factsOf([]), at(29.4), pointOf, ['HERE', 'L21', 'THERE']), ['THERE'], 'an airway is no fix');
});

const flight = (...of) => ({ id: 'f1', facts: factsOf(...of) });

test('the next fix, and for its holder whose airspace comes next', () => {
  const route = ['HERE', 'NEAR', 'THERE'];
  assert.deepEqual(viewOf(at(29.4)).ahead(flight(route)), { fix: 'NEAR', position: 'B_CTR' });
  assert.deepEqual(viewOf(at(29.4)).ahead(flight(route, null)), { fix: 'NEAR', position: null }, 'nobody has it');
  assert.deepEqual(viewOf(at(29.4, { airborne: false })).ahead(flight(route)), { fix: 'NEAR', position: null });
  assert.deepEqual(viewOf(at(29.4, { courseDeg: 270 })).ahead(flight([])), { fix: null, position: null }, 'no plan, and no other airspace on its course');
  assert.equal(viewOf(null).ahead(flight(route)), null);
  const filed = { departure: 'LTAG', route: 'LTAG NEAR L21 THERE LCRA', destination: 'LCRA' };
  assert.deepEqual(viewOf(at(29.4), { filed }).ahead(flight([])), { fix: 'NEAR', position: 'B_CTR' }, 'the filed route while nothing was cleared');
});

test('worked out once in five seconds, and at once when the flight changes', () => {
  const clock = { t: 0 };
  const v = viewOf(at(29.4), { clock });
  const f = flight(['NEAR', 'THERE']);
  v.ahead(f); v.ahead(f); clock.t = 4000; v.ahead(f);
  assert.equal(v.asked(), 1);
  v.ahead({ ...f });
  assert.equal(v.asked(), 2);
  clock.t = 5000; v.ahead(f);
  assert.equal(v.asked(), 3);
});

test('the way as places: a direct off the route too, and the airport at its end', () => {
  const filed = { departure: 'LTAG', route: 'NEAR L21 THERE', destination: 'LCRA' };
  assert.deepEqual(viewOf(at(29.4), { filed }).way(flight(['HERE', 'NEAR', 'THERE'])), ['NEAR', 'THERE', 'LCRA']);
  assert.deepEqual(viewOf(at(29.4)).way(flight(['NEAR'])), ['NEAR'], 'nobody knows where it goes');
  const direct = { state: 'DIRECT', values: { route: [], fix: 'SOUTH', heading: null, hold: null, instruction: null } };
  assert.deepEqual(viewOf(at(29.4)).way(flight([], 'A_CTR', direct)), ['SOUTH']);
});

test('cleared for an approach: its route is over, the next fix and the next airspace are the approach\'s', () => {
  const field = inventedField({ at: { lat: 35, lon: 33 }, courseTrue: 90 });
  const procedure = procedureFrom(field.chart, field.geometry, { end: 'LCRA/28', type: 'ILS' });
  const approach = { type: 'ILS', runwayEnd: 'LCRA/28', start: 'HI', joins: { fix: 'QQHII' } };
  const cleared = flight(['HERE', 'NEAR'], 'A_CTR', { state: 'APPROACH_CLEARED', values: { route: ['HERE', 'NEAR'], fix: null, heading: null, hold: null, instruction: null, approach } });
  const view = viewOf(at(29.4), { procedure });
  assert.deepEqual(view.ahead(cleared), { fix: 'QQHII', position: 'B_CTR' });
  assert.deepEqual(view.way(cleared).filter(Boolean), ['QQHII', 'QQLOO', 'QQFAF', 'QQSTP', '28']);
  assert.deepEqual(viewOf(at(29.4)).way(cleared), ['28'], 'no published approach: the runway alone');
});
