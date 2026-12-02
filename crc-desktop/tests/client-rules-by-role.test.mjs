/* The client's rule mirrors are keyed by role (docs/wip/DES-ROLES.md §4.2, docs/wip/ROLES-PLAN-S4.md Task C2): a Position of
   another Facility with the same role gets the same answer as the shipped one, and a Position the topology does not name
   gets no role's answer. The topology is the shipped one plus a made-up KONYA (KONYA_LC role LC, KONYA_GC GC, KONYA_AP AP). */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedTopology } from './helpers/topology-fixture.mjs';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';
import { canActOnState } from '../app/public/js/panels/efsp/efsp-nla.js';
import { createStripOriginsFor } from '../app/public/js/panels/efsp/panel/create-strip.js';
import { combinationOf, isCombinedAtLocal } from '../app/public/js/panels/efsp/combination-rules.js';
import { divertOffer } from '../app/public/js/panels/efsp/divert-rules.js';
import { holdsFormationGrant } from '../app/public/js/panels/efsp/formation-rules.js';
import { runwayStatusActionsFor } from '../app/public/js/panels/efsp/runway-status-rules.js';
import { patternConversionsFor } from '../app/public/js/panels/efsp/pattern-rules.js';
import { compactBlocksFor, faceLayoutFor } from '../app/public/js/panels/efsp/strip-fields.js';
import { airspaceRowOf } from '../app/public/js/panels/efsp/airspace-capabilities.js';
import { approvesAirspaceEntry, convertsToArrival } from '../app/public/js/panels/efsp/bay/authority-mirror.js';
import { finalHandoffOffered } from '../app/public/js/panels/efsp/sfa-state.js';

const KONYA = {
  facilityId: 'KONYA', displayOrder: 5,
  positions: [{ positionId: 'KONYA_LC', role: 'LC' }, { positionId: 'KONYA_GC', role: 'GC' }, { positionId: 'KONYA_AP', role: 'AP' }],
  departureHandoff: {}, arrivalFrom: {}, tofiPartners: {}, consolidation: {}, receivers: {},
};
setFacilityTopology([...shippedTopology(), KONYA]);

const strip = (ownerPositionId, extra = {}) => ({
  stripId: 's', ownerPositionId, stripType: 'ARRIVAL', state: 'INBOUND', coordination: null, tofiCoordination: null, ...extra,
});
const originsOf = (id) => createStripOriginsFor(id).map(o => ({ stripType: o.stripType, initialState: o.initialState }));
const RUNWAY = { runways: [{ runwayId: '05/23', status: 'OPEN', ends: ['05', '23'] }], activeRunway: '05' };
const kinds = (actions) => actions.map(a => `${a.kind}/${a.label}`);

test('state owners: KONYA_GC works a DEPARTURE at TAXI as GC does', () => {
  assert.equal(canActOnState('KONYA_GC', 'DEPARTURE', 'TAXI'), canActOnState('GC', 'DEPARTURE', 'TAXI'));
  assert.equal(canActOnState('KONYA_GC', 'DEPARTURE', 'TAXI'), true);
});

test('create-strip origins: KONYA_AP originates what AP does, as itself', () => {
  assert.deepEqual(originsOf('KONYA_AP'), originsOf('AP'));
  assert.ok(createStripOriginsFor('KONYA_AP').every(o => o.actingPositionId === 'KONYA_AP'));
});

test('combination: KONYA_LC with KONYA_GC is combined at local', () => {
  assert.equal(isCombinedAtLocal('KONYA_LC', ['KONYA_GC']), true);
  const lc = { positionId: 'KONYA_LC', combinedWith: ['KONYA_GC'], frequencies: [] };
  const gc = { positionId: 'KONYA_GC', combinedWith: ['KONYA_LC'], frequencies: [] };
  assert.deepEqual(combinationOf([lc, gc], ['KONYA_LC', 'KONYA_GC']).positions, ['KONYA_LC', 'KONYA_GC']);
});

test('divert: KONYA_AP is offered it on an inbound arrival as AP is', () => {
  assert.deepEqual(divertOffer(strip('KONYA_AP')), divertOffer(strip('AP')));
});

test('formation: KONYA_AP holds the grant on its own Strip as AP does', () => {
  assert.equal(holdsFormationGrant(strip('KONYA_AP'), ['KONYA_AP']), holdsFormationGrant(strip('AP'), ['AP']));
});

test('runway status: KONYA_LC is offered what LC is', () => {
  assert.deepEqual(kinds(runwayStatusActionsFor(RUNWAY, ['KONYA_LC'])), kinds(runwayStatusActionsFor(RUNWAY, ['LC'])));
});

test('pattern: KONYA_LC may turn its departure into closed traffic as LC may', () => {
  const dep = (id) => strip(id, { stripType: 'DEPARTURE', state: 'DEPARTED' });
  assert.deepEqual(patternConversionsFor(dep('KONYA_LC'), 'KONYA_LC'), patternConversionsFor(dep('LC'), 'LC'));
});

test('strip fields: KONYA_GC\'s departure face is GC\'s, 9A-TAXI last', () => {
  assert.deepEqual(compactBlocksFor('DEPARTURE', 'KONYA_GC', null), compactBlocksFor('DEPARTURE', 'GC', null));
  assert.equal(compactBlocksFor('DEPARTURE', 'KONYA_GC', null).at(-1), '9A-TAXI');
});

test('airspace rows: KONYA_AP has AP\'s row', () => {
  assert.deepEqual(airspaceRowOf('KONYA_AP'), airspaceRowOf('AP'));
});

test('airspace entry and Convert to Arrival: KONYA_AP as AP', () => {
  assert.equal(approvesAirspaceEntry('KONYA_AP'), approvesAirspaceEntry('AP'));
  assert.equal(convertsToArrival('KONYA_AP'), convertsToArrival('AP'));
});

test('SFA: KONYA_AP hands an arrival on a rotating frequency to the final controller as AP does', () => {
  const bay = { sfaPool: [{ rackId: 'r1', mhz: 233.1, use: 'ROTATION' }] };
  const fd = { comms: { workingFrequencyMhz: 233.1 } };
  assert.equal(finalHandoffOffered(strip('KONYA_AP'), fd, ['KONYA_AP'], bay), finalHandoffOffered(strip('AP'), fd, ['AP'], bay));
});

test('a Position the topology does not name has no role: no owner, no row, the strip type\'s fallback fields', () => {
  assert.equal(canActOnState('NOBODY', 'DEPARTURE', 'TAXI'), false);
  assert.deepEqual(createStripOriginsFor('NOBODY'), []);
  assert.equal(isCombinedAtLocal('NOBODY', ['GC']), false);
  assert.equal(divertOffer(strip('NOBODY')), null);
  assert.deepEqual(airspaceRowOf('NOBODY'), airspaceRowOf(null));
  assert.equal(approvesAirspaceEntry('NOBODY'), false);
  assert.deepEqual(faceLayoutFor('DEPARTURE', 'NOBODY', null).rowStarts, []);
  assert.deepEqual(compactBlocksFor('DEPARTURE', 'NOBODY', null), compactBlocksFor('DEPARTURE', undefined, null));
});
