
/* The Position tab strip doubles as the drag drop-target surface, and used
   to render tabs ONLY for Positions the controller holds — so a controller
   holding one Position had nowhere to drag a handoff. Covers the pure
   tab-set computation; the DOM render around it stays untested, as the rest
   of this file's UI does. */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { computePositionTabs } from '../app/public/js/panels/efsp/panel/tabs.js';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';
import { shippedTopology } from './helpers/topology-fixture.mjs';

// The tab rules read a Position's role from the snapshot's topology (DES-ROLES §4.2).
setFacilityTopology(shippedTopology());

const BAYS = [
  { bayId: 'ops-proposed', positionId: 'OPS', facilityId: 'INCIRLIK' },
  { bayId: 'cd-pending', positionId: 'CD', facilityId: 'INCIRLIK' },
  { bayId: 'gnd-taxi', positionId: 'GC', facilityId: 'INCIRLIK' },
  { bayId: 'ctr-enroute', positionId: 'CTR', facilityId: 'CENTER' },
  { bayId: 'tac-c2-tasked', positionId: 'TAC_C2', facilityId: 'TACTICAL' },
];

test('a single-Position controller still gets a drop target for every other Position at that Facility', () => {
  const tabs = computePositionTabs(BAYS, ['OPS']);
  assert.deepEqual(tabs.map(t => t.positionId), ['OPS', 'CD', 'GC']);
  assert.deepEqual(tabs.map(t => t.signedOn), [true, false, false]);
});

test('signed-on Positions come first, so the tabs a controller actually works in stay leftmost', () => {
  const tabs = computePositionTabs(BAYS, ['GC']);
  assert.equal(tabs[0].positionId, 'GC');
  assert.equal(tabs[0].signedOn, true);
  assert.equal(tabs.slice(1).every(t => t.signedOn === false), true);
});

test('Positions at a Facility the controller holds nothing at are never offered — TransferStrip is per-Facility, so that drop could only ever fail', () => {
  const tabs = computePositionTabs(BAYS, ['OPS']);
  assert.equal(tabs.some(t => t.facilityId !== 'INCIRLIK'), false);
});

test('holding Positions at two Facilities surfaces drop targets at both, and only those two', () => {
  const tabs = computePositionTabs(BAYS, ['OPS', 'CTR']);
  assert.deepEqual(tabs.filter(t => t.signedOn).map(t => t.positionId).sort(), ['CTR', 'OPS']);
  assert.equal(tabs.some(t => t.facilityId === 'TACTICAL'), false);
  assert.deepEqual(tabs.filter(t => !t.signedOn).map(t => t.positionId), ['CD', 'GC']);
});

test('only signed-on Positions carry their Bays — a drop-only tab has nothing to page through', () => {
  const tabs = computePositionTabs(BAYS, ['OPS']);
  assert.equal(tabs.find(t => t.positionId === 'OPS').bays.length, 1);
  assert.deepEqual(tabs.find(t => t.positionId === 'CD').bays, []);
});

test('holding nothing renders no tabs at all, not every Position in the system', () => {
  assert.deepEqual(computePositionTabs(BAYS, []), []);
});

test('missing inputs are tolerated rather than thrown on — the snapshot may not have landed yet', () => {
  assert.deepEqual(computePositionTabs(undefined, undefined), []);
  assert.deepEqual(computePositionTabs(BAYS, undefined), []);
});

test('UI-A H59: a controller holding only JTAC gets no drop-only tab for TAC_C2, AIC or GCI', () => {
  const tactical = [
    { bayId: 'tac-c2-tasked', positionId: 'TAC_C2', facilityId: 'TACTICAL' },
    { bayId: 'aic-on-station', positionId: 'AIC', facilityId: 'TACTICAL' },
    { bayId: 'gci-tasked', positionId: 'GCI', facilityId: 'TACTICAL' },
    { bayId: 'jtac-tasked', positionId: 'JTAC', facilityId: 'TACTICAL' },
  ];
  assert.deepEqual(computePositionTabs(tactical, ['JTAC']).map(t => t.positionId), ['JTAC']);
  const withAic = computePositionTabs(tactical, ['AIC']);
  assert.deepEqual(withAic.map(t => t.positionId), ['AIC', 'TAC_C2', 'GCI', 'JTAC'], 'AIC still drags to TAC_C2');
  assert.deepEqual(computePositionTabs(tactical, ['JTAC', 'AIC']).map(t => t.positionId).sort(), ['AIC', 'GCI', 'JTAC', 'TAC_C2']);
});
