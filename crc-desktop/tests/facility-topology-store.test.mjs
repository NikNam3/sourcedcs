/* The Facility directory comes from the snapshot (docs/wip/DES-ROLES.md §4.7, ruling 2a): facility-topology.js holds
   the wire's `facilityTopology`, with no seed and no static fallback. Before the first snapshot everything answers
   empty or null and nothing throws, and the radio-only page still builds. */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as topo from '../app/public/js/panels/efsp/facility-topology.js';
import { readRadioInputs } from '../app/public/js/radio/radio-inputs.js';
import { setSignedOnAt, getSignedOnPositions } from '../app/public/js/panels/efsp/signed-on-state.js';
import { applyEfspSnapshot } from '../app/public/js/panels/efsp/efsp-state.js';
import { shippedTopology } from './helpers/topology-fixture.mjs';

test('before any topology: empty answers, nulls, nothing throws', () => {
  topo.setFacilityTopology(undefined);
  assert.equal(topo.hasTopology(), false);
  assert.deepEqual(topo.facilityIds(), []);
  assert.deepEqual(topo.positionsOf('INCIRLIK'), []);
  assert.equal(topo.facilityOfPosition('AP'), null);
  assert.equal(topo.roleOf('AP'), null);
  assert.deepEqual(topo.positionsWithRole('CARRIER', 'CV_APP'), []);
});

test('with no topology the radio inputs still build', () => {
  topo.setFacilityTopology(null);
  assert.doesNotThrow(() => readRadioInputs());
  assert.ok(Array.isArray(readRadioInputs().staffed));
});

test('hasTopology means a snapshot\'s facilityTopology was received, even an empty one; a reset clears it', async () => {
  topo.setFacilityTopology(null);
  assert.equal(topo.hasTopology(), false);
  topo.setFacilityTopology([]);
  assert.equal(topo.hasTopology(), true, 'an empty directory is a received one');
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

// The shipped Facilities in display order: Incirlik, then one per ACC on the Syria map (DES-OPENAIP §5).
const SHIPPED = ['INCIRLIK', 'ANKARA', 'NICOSIA', 'ERCAN', 'ATHENS', 'DAMASCUS', 'BEIRUT', 'TELAVIV', 'AMMAN', 'BAGHDAD', 'KONYA', 'FACSFAC', 'CARRIER'];

test('the shipped topology: Facilities in display order, roles, positions', () => {
  topo.setFacilityTopology(shippedTopology());
  assert.equal(topo.hasTopology(), true);
  assert.deepEqual(topo.facilityIds(), SHIPPED);
  assert.equal(topo.roleOf('AP'), 'AP');
  assert.equal(topo.facilityOfPosition('AP'), 'INCIRLIK');
  assert.equal(topo.facilityOfPosition('RNG1'), null, 'no guess for an unknown id');
  assert.deepEqual(topo.positionsWithRole('INCIRLIK', 'AP'), ['AP']);
  assert.deepEqual(topo.positionsOf('NICOSIA'), ['NIC']);
});

test('an added Facility (ADANA, display order 100) shows in its place, no code change', () => {
  const list = shippedTopology();
  list.unshift({
    facilityId: 'ADANA', displayOrder: 100, positions: [{ positionId: 'ADA_TWR', role: 'LC', receives: [] }], consolidation: {},
  });
  topo.setFacilityTopology(list);
  assert.deepEqual(topo.facilityIds(), [...SHIPPED, 'ADANA']);
  assert.equal(topo.roleOf('ADA_TWR'), 'LC');
  assert.deepEqual(topo.positionsWithRole('ADANA', 'LC'), ['ADA_TWR']);
});

test('which Facility combines neighbours, and the airports its Positions work', () => {
  topo.setFacilityTopology(shippedTopology());
  assert.deepEqual(topo.facilityIds().filter(topo.combinesNeighbours), ['ANKARA']);
  assert.deepEqual(topo.facilityTopology()[0].airports.map(a => a.field), ['LTAG']);
});

test('a snapshot sets the directory; one without facilityTopology leaves it as it was', () => {
  topo.setFacilityTopology([]);
  applyEfspSnapshot({ strips: [], positions: [], facilityTopology: shippedTopology() });
  assert.equal(topo.facilityOfPosition('GC'), 'INCIRLIK');
  applyEfspSnapshot({ strips: [], positions: [] });
  assert.equal(topo.facilityOfPosition('GC'), 'INCIRLIK');
});

test('a Position\'s strip sections, whether it may make a strip, and where one starts', () => {
  topo.setFacilityTopology(shippedTopology());
  assert.deepEqual(topo.sectionsOf('GC'), ['outbound', 'inbound']);
  assert.deepEqual(['CD', 'GC', 'LC'].map(p => [topo.mayCreate(p), topo.startsAirborne(p)]), [[true, false], [false, false], [true, true]]);
  assert.deepEqual([topo.sectionsOf('X'), topo.mayCreate('X'), topo.startsAirborne('X')], [[], false, false]);
  topo.setFacilityTopology(null);
  assert.deepEqual(topo.sectionsOf('GC'), []);
});
