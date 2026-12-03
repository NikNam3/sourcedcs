/* The Facility directory comes from the snapshot (docs/wip/DES-ROLES.md §4.7, ruling 2a): facility-topology.js holds
   the wire's `facilityTopology`, with no seed and no static fallback. Before the first snapshot everything answers
   empty or null and nothing throws; the acting-as list says it is connecting, and the radio-only page still builds. */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as topo from '../app/public/js/panels/efsp/facility-topology.js';
import { actingAsModel } from '../app/public/js/panels/efsp/acting-as-model.js';
import { readRadioInputs } from '../app/public/js/radio/radio-inputs.js';
import { setSignedOnAt, getSignedOnPositions } from '../app/public/js/panels/efsp/signed-on-state.js';
import { applyEfspSnapshot } from '../app/public/js/panels/efsp/efsp-state.js';
import { shippedTopology } from './helpers/topology-fixture.mjs';

test('before any topology: empty answers, nulls, nothing throws', () => {
  topo.setFacilityTopology(undefined);
  assert.equal(topo.hasTopology(), false);
  assert.deepEqual(topo.facilityIds(), []);
  assert.deepEqual(topo.allFacilityIds(), []);
  assert.deepEqual(topo.positionsOf('INCIRLIK'), []);
  assert.equal(topo.facilityOfPosition('AP'), null);
  assert.equal(topo.roleOf('AP'), null);
  assert.deepEqual(topo.positionsWithRole('CARRIER', 'CV_APP'), []);
  assert.deepEqual(topo.handoffTargetsFor('CTR', 'ARRIVAL'), []);
  assert.deepEqual(topo.tofiPartnersOf('CTR'), []);
});

test('the acting-as list with no topology is connecting, and the radio inputs still build', () => {
  topo.setFacilityTopology(null);
  assert.deepEqual(actingAsModel(), { state: 'connecting', positions: [] });
  assert.doesNotThrow(() => readRadioInputs());
  assert.ok(Array.isArray(readRadioInputs().staffed));
});

test('hasTopology means a snapshot\'s facilityTopology was received, even an empty one; a reset clears it', async () => {
  topo.setFacilityTopology(null);
  assert.equal(topo.hasTopology(), false);
  topo.setFacilityTopology([]);
  assert.equal(topo.hasTopology(), true, 'an empty directory is a received one');
  assert.deepEqual(actingAsModel(), { state: 'ready', positions: [] });
  topo.setFacilityTopology(shippedTopology());
  const st = await import('../app/public/js/panels/efsp/efsp-state.js');
  st._resetEfspStateForTest();
  assert.equal(topo.hasTopology(), false, '_resetEfspStateForTest resets the topology');
  assert.equal(topo.roleOf('LC'), null);
});

test('a Facility signed on before the topology is kept, and the radio inputs list it', () => {
  topo.setFacilityTopology(null);
  setSignedOnAt('INCIRLIK', ['LC']);
  assert.deepEqual(getSignedOnPositions('INCIRLIK'), ['LC']);
  assert.deepEqual(readRadioInputs().staffed.map(s => `${s.facilityId}/${s.positionId}`), ['INCIRLIK/LC']);
  setSignedOnAt('INCIRLIK', []);
});

test('the shipped topology: Facilities in display order, roles, positions', () => {
  topo.setFacilityTopology(shippedTopology());
  assert.equal(topo.hasTopology(), true);
  assert.deepEqual(topo.facilityIds(), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER']);
  assert.deepEqual(topo.allFacilityIds(), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'RANGES']);
  assert.equal(topo.roleOf('CV_APP2'), 'CV_APP');
  assert.equal(topo.roleOf('AP'), 'AP');
  assert.equal(topo.facilityOfPosition('AP'), 'INCIRLIK');
  assert.equal(topo.facilityOfPosition('RNG1'), null, 'no RANGES guess for an unknown id');
  assert.deepEqual(topo.positionsWithRole('CARRIER', 'CV_APP'), ['CV_APP1', 'CV_APP2']);
  assert.deepEqual(topo.positionsOf('CENTER'), ['CTR']);
});

test('handoff targets follow the server rule', () => {
  topo.setFacilityTopology(shippedTopology());
  assert.deepEqual(topo.handoffTargetsFor('CTR', 'ARRIVAL'),
    [{ facilityId: 'INCIRLIK', positionId: 'AP' }, { facilityId: 'CARRIER', positionId: 'CV_MARSHAL' }]);
  assert.deepEqual(topo.handoffTargetsFor('AP', 'ARRIVAL'),
    [{ facilityId: 'CENTER', positionId: 'CTR' }, { facilityId: 'CARRIER', positionId: 'CV_MARSHAL' }]);
  assert.deepEqual(topo.handoffTargetsFor('AP', 'DEPARTURE'), [{ facilityId: 'CENTER', positionId: 'CTR' }]);
  assert.deepEqual(topo.handoffTargetsFor('AP', 'BOTH'),
    [{ facilityId: 'CENTER', positionId: 'CTR' }, { facilityId: 'CARRIER', positionId: 'CV_MARSHAL' }]);
  assert.deepEqual(topo.handoffTargetsFor('CTR', 'BOTH'), topo.handoffTargetsFor('CTR', 'ARRIVAL'));
  assert.deepEqual(topo.handoffTargetsFor('LC', 'ARRIVAL'), []);
  assert.deepEqual(topo.handoffTargetsFor('AP', null), []);
  assert.deepEqual(topo.tofiPartnersOf('CTR'),
    [{ facilityId: 'TACTICAL', positionId: 'TAC_C2' }, { facilityId: 'TACTICAL', positionId: 'GCI' }]);
});

test('an added Facility (KONYA, display order 5) shows after CARRIER, RANGES still last, no code change', () => {
  const list = shippedTopology({ ranges: ['RNG1'] });
  list.splice(list.length - 1, 0, {
    facilityId: 'KONYA', displayOrder: 5, positions: [{ positionId: 'KNY_TWR', role: 'LC' }],
    departureHandoff: {}, arrivalFrom: { KNY_TWR: ['CTR'] }, tofiPartners: {}, consolidation: {}, receivers: {},
  });
  topo.setFacilityTopology(list);
  assert.deepEqual(topo.facilityIds(), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'KONYA']);
  assert.deepEqual(topo.allFacilityIds(), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'KONYA', 'RANGES']);
  assert.equal(topo.roleOf('KNY_TWR'), 'LC');
  assert.equal(topo.roleOf('RNG1'), 'RANGE');
  assert.deepEqual(topo.positionsWithRole('KONYA', 'LC'), ['KNY_TWR']);
  assert.deepEqual(topo.handoffTargetsFor('CTR', 'ARRIVAL').map(t => t.positionId), ['AP', 'CV_MARSHAL', 'KNY_TWR']);
  const model = actingAsModel();
  assert.equal(model.state, 'ready');
  assert.deepEqual([...new Set(model.positions.map(p => p.facilityId))], ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'KONYA', 'RANGES']);
});

test('the acting-as list leaves out a Facility with no Position (RANGES with no range)', () => {
  topo.setFacilityTopology(shippedTopology());
  const model = actingAsModel();
  assert.equal(model.state, 'ready');
  assert.ok(!model.positions.some(p => p.facilityId === 'RANGES'));
  assert.deepEqual(model.positions.filter(p => p.facilityId === 'CENTER'), [{ facilityId: 'CENTER', positionId: 'CTR' }]);
});

test('a snapshot sets the directory; one without facilityTopology leaves it as it was', () => {
  topo.setFacilityTopology([]);
  applyEfspSnapshot({ strips: [], positions: [], facilityTopology: shippedTopology() });
  assert.equal(topo.facilityOfPosition('GC'), 'INCIRLIK');
  applyEfspSnapshot({ strips: [], positions: [] });
  assert.equal(topo.facilityOfPosition('GC'), 'INCIRLIK');
});

// Final review (slice 4): a positions entry with no `receives` is a wire error. It receives nothing (no fallback) and the
// console says so, once per Position however many snapshots repeat it.
test('a Position sent without receives warns once, per Position, across snapshots', (t) => {
  const warned = [];
  t.mock.method(console, 'warn', (...args) => { warned.push(args.join(' ')); });
  const list = () => [{
    facilityId: 'NORECV', displayOrder: 9, positions: [{ positionId: 'NR_A', role: 'AP' }, { positionId: 'NR_B', role: 'AP' }, { positionId: 'NR_C', role: 'AP', receives: [] }],
    departureHandoff: {}, arrivalFrom: {}, tofiPartners: {}, consolidation: {}, receivers: {},
  }];
  topo.setFacilityTopology(list());
  topo.setFacilityTopology(list());
  assert.equal(warned.length, 2, warned.join('\n'));
  assert.match(warned[0], /NR_A/);
  assert.match(warned[1], /NR_B/);
  assert.equal(topo.receivesStripType('NR_A', 'ARRIVAL'), false);
});

test('a derived Facility is the one the wire marks `derived` (DES-ROLES §4.3, slice 6), not a known id', () => {
  const entry = (facilityId, displayOrder, derived, positionId, role) => ({
    facilityId, displayOrder, derived, positions: [{ positionId, role, receives: [] }],
    departureHandoff: {}, arrivalFrom: {}, tofiPartners: {}, consolidation: {}, receivers: {},
  });
  topo.setFacilityTopology([entry('FIELD', 1, false, 'F_TWR', 'LC'), entry('PLAYGROUND', null, true, 'PG1', 'RANGE')]);
  assert.equal(topo.isDerivedFacility('PLAYGROUND'), true);
  assert.equal(topo.isDerivedFacility('FIELD'), false);
  assert.equal(topo.isDerivedFacility('RANGES'), false, 'an id the directory does not name is not derived');
  assert.equal(topo.isDerivedFacility(null), false);
  topo.setFacilityTopology([{ ...entry('OLD', null, undefined, 'O1', 'RANGE') }]);
  assert.equal(topo.isDerivedFacility('OLD'), false, 'only `derived: true` marks one (no guess from displayOrder)');
});
