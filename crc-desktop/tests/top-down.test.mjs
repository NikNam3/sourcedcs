/* Which map a held flight is worked on (docs/adr/0210): its Position's own, else the next higher one that can be seen. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { contactState, noteOwnership } from '../app/public/js/contact-state.js';
import { highestMaps, placeOf, standpointOf, takenOver } from '../app/public/js/maps/top-down.js';
import { withTaken } from '../app/public/js/maps/approach-look.js';
import { isDrawnOn } from '../app/public/js/maps/ship-maps.js';
import { isAtcOn, MAP_TYPES } from '../app/public/js/maps/map-types.js';
import { mapLabel } from '../app/public/js/maps/saved-maps.js';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';

const ground = (field) => ({ type: 'GROUND', field, at: { lat: 37, lon: 35 }, ends: [] });
const facility = (facilityId, displayOrder, positions) => ({ facilityId, displayOrder, positions: Object.entries(positions).map(([positionId, maps]) => ({ positionId, maps })) });
setFacilityTopology([
  facility('NORTH', 1, { NG: [ground('AAAA')], NL: [ground('AAAA'), { type: 'APPROACH' }], NA: [{ type: 'APPROACH' }] }),
  facility('SOUTH', 2, { SG: [ground('BBBB')], SA: [{ type: 'APPROACH' }] }),
  facility('MID', 3, { M1: [{ type: 'CENTER' }], M2: [{ type: 'CENTER' }] }),
  facility('WING', 4, { TC: [{ type: 'TACTICAL' }] }),
  { ...facility('SHIP', 5, { ST: [{ type: 'APPROACH' }] }), ships: [{ ship: 'CVN1', at: null, positions: ['ST'] }] },
]);
const G = { type: 'GROUND', field: 'AAAA' }, A = { type: 'APPROACH', facility: 'NORTH' }, S = { type: 'APPROACH', facility: 'SOUTH' }, C = { type: 'CENTER' };
/** What each visible map is to the Position. */
const on = (position, ...visible) => visible.map(m => placeOf(position, m, visible)).join(' ');

test('its own map while it can be seen, else the next higher one alone', () => {
  assert.equal(on('NL', G, A, C), 'OWN ASIDE ASIDE');
  assert.equal(on('NL', A, C), 'TAKEN ASIDE');
  assert.equal(on('NL', C), 'TAKEN');
  assert.equal(on('NA', C), 'TAKEN');
  assert.equal(on('M1', C), 'OWN');
});

test('never a lower map, nor another Facility\'s', () => {
  assert.equal(on('M1', A, G), 'ASIDE ASIDE');
  assert.equal(on('NL', S, C), 'ASIDE TAKEN');
  assert.equal(on('SG', A), 'ASIDE');
  assert.equal(on('TC', A, C), 'ASIDE ASIDE');
});

test('what a map stands in for: every closed map below it, but none another one has', () => {
  const taken = (map, ...visible) => takenOver(map, visible, ['NL', 'NA', 'SA', 'M1']).map(mapLabel);
  assert.deepEqual(taken(C, C), ['GROUND AAAA', 'APPROACH NORTH', 'APPROACH SOUTH']);
  assert.deepEqual(taken(C, C, A), ['APPROACH SOUTH']);
  assert.deepEqual(taken(A, C, A), ['GROUND AAAA']);
  assert.deepEqual(taken(C, C, G, A, S), []);
});

test('a Center map draws what it or the Approach map it stands in for has on', () => {
  const center = { ...MAP_TYPES.CENTER.defaults, final: 0, routes: 'Low' }, approach = { ...MAP_TYPES.APPROACH.defaults, sectors: false, routes: 'High', water: false };
  const { ctr, final, sectors, routes, water, minimums } = withTaken(center, approach);
  assert.deepEqual({ ctr, final, sectors, routes, water, minimums }, { ctr: true, final: 25, sectors: true, routes: 'Low', water: true, minimums: false });
});

test('the highest map stays: one for both Centers, and one each where neither is above the other', () => {
  const highest = (...positions) => highestMaps(positions).map(mapLabel);
  assert.deepEqual(highest('NG', 'NA', 'M1', 'M2'), ['CENTER']);
  assert.deepEqual(highest('NG', 'NA', 'SA'), ['APPROACH NORTH', 'APPROACH SOUTH']);
  assert.deepEqual(highest('NL', 'SA'), ['GROUND AAAA', 'APPROACH SOUTH']);
  assert.deepEqual(highest('TC', 'M1'), ['TACTICAL', 'CENTER'].map(t => mapLabel({ type: t })));
  assert.deepEqual(highest(), []);
});

test('Ground and tactical maps do not tell the controller\'s Positions apart', () => {
  assert.equal(standpointOf(G, [G, A])('NA'), 'OWN');
  assert.equal(standpointOf(A, [G, A])('NL'), 'ASIDE');
});

test('mine on another map is short, and one offered to the Position of this map is an offer', () => {
  const rel = (more) => noteOwnership({ associated: true, flightId: 'f', mine: true, place: 'OWN', ...more }, 0);
  assert.equal(contactState(rel({ place: 'ASIDE' }), true, 0), 'ASIDE');
  assert.equal(contactState(rel({ place: 'TAKEN' }), true, 0), 'MINE');
  assert.equal(contactState(rel({ place: 'ASIDE', handoffIn: {} }), true, 0), 'OFFERED');
});

test('no Center stands in for a ship, and she is drawn on her own map and on the Center map of whose airspace she is in', () => {
  const own = { type: 'APPROACH', facility: 'SHIP' }, look = { id: 'CVN1', picture: { area: { within: ['SEA'] } } }, areas = [{ id: 'SEA', owners: ['M2'] }, { id: 'LAND', owners: ['M1'] }];
  assert.equal(on('ST', C), 'ASIDE');
  assert.deepEqual(takenOver(C, [C], ['ST', 'M1']), []);
  assert.deepEqual([highestMaps(['ST', 'M1']).map(mapLabel), highestMaps(['ST'])], [['CENTER'], []], 'her map can be closed: her flights are on her panels');
  assert.deepEqual([own, A, C].map(m => isDrawnOn(m, look, areas, ['ST', 'M1'])), [true, false, false]);
  assert.equal(isDrawnOn(C, look, areas, ['ST', 'M2']), true);
});

test('only the tactical map lets the server say how a contact is drawn', () => {
  const seen = { scheme: 'TACTICAL' };
  assert.deepEqual(['TACTICAL', 'CENTER', 'APPROACH', 'GROUND'].map(type => isAtcOn(type, seen)), [false, true, true, true]);
  assert.equal(isAtcOn('TACTICAL', { scheme: 'ATC' }), true);
});
