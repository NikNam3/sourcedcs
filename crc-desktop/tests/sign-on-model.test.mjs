/* What can be picked on the sign-on map and what is picked (panels/sign-on/model.js), over the shipped Facilities. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedTopology } from './helpers/topology-fixture.mjs';
import { changesOf, find, layersOf, offMap, placesOf, startDraft, toggle } from '../app/public/js/panels/sign-on/model.js';
import { namesOf } from '../app/public/js/panels/sign-on/view.js';

const topology = shippedTopology();
const ring = (n) => ({ source: 'POLYGON', points: [[n, 30], [n + 1, 30], [n + 1, 31]] });
const area = (id, owners, geometry, floorFt, limits) => ({ id, kind: 'JURISDICTION', owners, geometry, floorFt, limits });
const areas = [
  area('LTAA-15U-C', ['LTAA15U'], ring(1), 32500, 'FL325–FL660'), area('LTAA-15L-C', ['LTAA15L'], ring(1), 24500, 'FL245–FL325'),
  area('LTAA-15L-E', ['LTAA15L'], ring(1), 0, 'GND–FL245'), area('LTAA-14L-C', ['LTAA14L'], ring(2), 0, 'GND–FL325'),
  area('ADANA-MTMA', ['AP'], ring(3), 0, 'GND–FL245'), area('LCCC-C', ['NIC'], ring(4), 0, 'GND–UNL'),
  { id: 'MOAE', kind: 'AREA', geometry: ring(5), limits: '5000–15000' },
];
const airports = [{ name: 'Incirlik', icao: 'LTAG', lat: 37, lon: 35.4 }, { name: 'Adana', icao: 'LTAF', lat: 36.9, lon: 35.2 }];
const places = placesOf({ topology, areas, airports });
const place = (id) => places.find(p => p.id === id);

test('the places: the layers of one outline are one, an airport has its Positions, what has neither is still there', () => {
  assert.deepEqual([place('LTAA15').kind, place('LTAA15').facilityId, place('LTAA15').positions], ['AIRSPACE', 'ANKARA', ['LTAA15L', 'LTAA15U']]);
  assert.deepEqual(place('LTAA14').positions, ['LTAA14L']);
  assert.deepEqual([place('NIC').kind, place('NIC').outlines], ['AIRSPACE', [ring(4)]]);
  assert.equal(place('LTAA15').outlines.length, 1);
  const ltag = place('LTAG');
  assert.deepEqual([ltag.kind, ltag.facilityId, ltag.name, ltag.at, ltag.positions], ['AIRPORT', 'INCIRLIK', 'Incirlik', { lat: 37, lon: 35.4 }, ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR']]);
  assert.deepEqual(ltag.outlines, [ring(3)], 'an approach\'s airspace belongs to its airport');
  assert.equal(places.some(p => p.kind === 'AIRSPACE' && p.positions.includes('AP')), false);
  assert.equal(place('LTAF'), undefined, 'an airport nobody works is none');
  const all = topology.flatMap(f => f.positions.map(p => p.positionId));
  assert.deepEqual(places.flatMap(p => p.positions).sort(), [...all].sort(), 'every Position once');
});

test('a ship is a place in the middle of her sea with everybody who works her; what is on no map is listed', () => {
  const ship = place('CVN72');
  assert.deepEqual([ship.kind, ship.facilityId, ship.at, ship.positions.length], ['SHIP', 'CARRIER', { lat: 35.04, lon: 34.82 }, 8]);
  assert.equal(offMap(places).some(p => p === ship || p.id === 'LTAG' || p.id === 'S15'), false);
  const bare = placesOf({ topology, areas: [], airports: [] });
  assert.deepEqual(new Set(offMap(bare).flatMap(p => p.positions).concat(ship.positions)), new Set(topology.flatMap(f => f.positions.map(p => p.positionId))), 'nobody is unreachable');
});

test('the layers of a place, from the ground up, each with its letter and its limits', () => {
  assert.deepEqual(layersOf(place('LTAA15')), [{ positionId: 'LTAA15L', letter: 'L', limits: 'GND–FL325' }, { positionId: 'LTAA15U', letter: 'U', limits: 'FL325–FL660' }]);
});

test('two Centers with a sector of the same number: two places, two names; FIND by the number has both', () => {
  const north = { facilityId: 'NORTH', positions: ['LCCC15L', 'LCCC15U'].map(positionId => ({ positionId })), airports: [] };
  const both = placesOf({ topology: [...topology, north], airports, areas: [...areas,
    area('N-15L', ['LCCC15L'], ring(6), 0, 'GND–FL325'), area('N-15U', ['LCCC15U'], ring(6), 32500, 'FL325–FL660')] });
  assert.deepEqual(both.filter(p => /15$/.test(p.id)).map(p => [p.facilityId, p.id]), [['ANKARA', 'LTAA15'], ['NORTH', 'LCCC15']]);
  assert.equal(namesOf(both, ['LTAA15L', 'LTAA15U', 'LCCC15L']), 'LTAA15 LCCC15L');
  assert.deepEqual(find(both, '15u').map(f => f.positionId), ['LTAA15U', 'LCCC15U']);
  assert.deepEqual(find(both, 'LCCC15').map(f => f.positionId), ['LCCC15L', 'LCCC15U']);
});

test('with no areas and no airports every Position is still found', () => {
  const bare = placesOf({ topology, areas: [], airports: [] });
  assert.deepEqual(find(bare, 'LTAA15').map(f => f.positionId), ['LTAA15L', 'LTAA15U']);
  assert.deepEqual(find(bare, 'LTAG LC').map(f => f.positionId), ['LC']);
  assert.equal(find(bare, '').length, 0);
});

test('find: a number, an airport with a Position, a Facility', () => {
  const ids = (text) => find(places, text).map(f => f.positionId);
  assert.deepEqual(ids('15'), ['LTAA15L', 'LTAA15U']);
  assert.deepEqual(ids('15u'), ['LTAA15U']);
  assert.deepEqual(ids('ltaa15u'), ['LTAA15U']);
  assert.deepEqual(ids('ankara 14'), ['LTAA14L', 'LTAA14U'], 'its layer with no airspace here too');
  assert.deepEqual(ids('ltag lc'), ['LC']);
  assert.deepEqual(ids('INC'), ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR']);
  assert.deepEqual(ids('nic'), ['NIC']);
  assert.deepEqual(ids('nowhere'), []);
});

test('toggle: what the server says may be added or left out; free where it has no say', () => {
  const answer = { addable: ['LTAA15L'], droppable: ['LTAA14L'] };
  assert.deepEqual(toggle(['LTAA14L'], ['LTAA16L'], answer), ['LTAA14L']);
  assert.deepEqual(toggle(['LTAA14L'], ['LTAA15L', 'LTAA15U'], answer), ['LTAA14L', 'LTAA15L', 'LTAA15U'], 'a whole sector on one of its layers');
  assert.deepEqual(toggle(['LTAA14L', 'LTAA15L'], ['LTAA15L'], answer), ['LTAA14L', 'LTAA15L'], 'it would cut the rest in two');
  assert.deepEqual(toggle(['LTAA14L', 'LTAA15L', 'LTAA15U'], ['LTAA15L', 'LTAA15U'], answer), ['LTAA14L'], 'several at once: the server judges the rest');
  assert.deepEqual(toggle([], ['AP'], null), ['AP']);
  assert.deepEqual(toggle(['AP'], ['AP'], null), []);
});

test('only the Facilities that changed are declared', () => {
  assert.deepEqual(changesOf({ ANKARA: ['LTAA15L'], INCIRLIK: ['AP'] }, { ANKARA: ['LTAA15L'], INCIRLIK: ['AP', 'LC'], NICOSIA: ['NIC'] }),
    [{ facilityId: 'INCIRLIK', signedOn: ['AP', 'LC'] }, { facilityId: 'NICOSIA', signedOn: ['NIC'] }]);
  assert.deepEqual(changesOf({ ANKARA: ['LTAA15L', 'LTAA15U'] }, { ANKARA: ['LTAA15U', 'LTAA15L'] }), []);
  assert.deepEqual(changesOf({ ANKARA: ['LTAA15L'] }, {}), [{ facilityId: 'ANKARA', signedOn: [] }]);
});

test('a start picks the last Positions, without one somebody holds or that is gone', () => {
  const positions = [{ positionId: 'LTAA15L', facilityId: 'ANKARA', primary: null }, { positionId: 'LTAA15U', facilityId: 'ANKARA', primary: { controllerId: 'me' } },
    { positionId: 'LTAA14L', facilityId: 'ANKARA', primary: { controllerId: 'bob' } }];
  assert.deepEqual(startDraft({ ANKARA: ['LTAA15L', 'LTAA15U', 'LTAA14L', 'CTR'], GONE: ['X'] }, positions, 'me'), { ANKARA: ['LTAA15L', 'LTAA15U'] });
  assert.deepEqual(startDraft(null, positions, 'me'), {});
});
