/* The client's rule mirrors are keyed by role (docs/wip/DES-ROLES.md §4.2, docs/wip/ROLES-PLAN-S4.md Task C2): a Position of
   another Facility with the same role gets the same answer as the shipped one, and a Position the topology does not name
   gets no role's answer. The topology is the shipped one plus a made-up KONYA (KONYA_LC role LC, KONYA_GC GC, KONYA_AP AP). */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedTopology } from './helpers/topology-fixture.mjs';
import { shippedBays, shippedPositionIds } from './helpers/server-config.mjs';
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
import { finalHandoffOffered, sfaRows } from '../app/public/js/panels/efsp/sfa-state.js';
import { carrierActingFor } from '../app/public/js/panels/efsp/carrier-send.js';

const KONYA = {
  facilityId: 'KONYA', displayOrder: 5,
  positions: [{ positionId: 'KONYA_LC', role: 'LC' }, { positionId: 'KONYA_GC', role: 'GC' }, { positionId: 'KONYA_AP', role: 'AP' }],
  departureHandoff: {}, arrivalFrom: {}, tofiPartners: {}, consolidation: {}, receivers: {},
};
setFacilityTopology([...shippedTopology(), KONYA]);

const strip = (ownerPositionId, extra = {}) => ({
  stripId: 's', ownerPositionId, stripType: 'ARRIVAL', state: 'INBOUND', coordination: null, tofiCoordination: null, ...extra,
});
// The Bays the snapshot carries (crc-sync getAllBays's shape): AP's shipped three and KONYA_AP's own, with other ids.
// Each has an SFA Bay with a `view` that implies INBOUND too, as the shipped `ap-sfa` does: never an origin.
const BAYS = [
  { bayId: 'ap-inbound', positionId: 'AP', facilityId: 'INCIRLIK', impliesState: 'INBOUND', rackIds: ['main'] },
  { bayId: 'ap-overflight', positionId: 'AP', facilityId: 'INCIRLIK', holdsStripType: 'OVERFLIGHT', rackIds: ['main'] },
  { bayId: 'ap-sfa', positionId: 'AP', facilityId: 'INCIRLIK', impliesState: 'INBOUND', view: 'sfa-freqs', rackIds: [] },
  { bayId: 'konya-ap-arrivals', positionId: 'KONYA_AP', facilityId: 'KONYA', impliesState: 'INBOUND', rackIds: ['main'] },
  { bayId: 'konya-ap-transit', positionId: 'KONYA_AP', facilityId: 'KONYA', holdsStripType: 'OVERFLIGHT', rackIds: ['main'] },
  { bayId: 'konya-ap-sfa', positionId: 'KONYA_AP', facilityId: 'KONYA', impliesState: 'INBOUND', view: 'sfa-freqs', rackIds: [] },
];
// Every shipped Position's create-strip origins before slice 4 (eef6aa0b's CREATE_STRIP_ORIGINS): a lost button fails.
const SHIPPED_ORIGINS = [
  { actingPositionId: 'OPS', bayId: 'ops-proposed', stripType: undefined, initialState: undefined },
  { actingPositionId: 'CD', bayId: 'cd-pending-clearance', stripType: undefined, initialState: 'PENDING_CLEARANCE' },
  { actingPositionId: 'AP', bayId: 'ap-inbound', stripType: 'ARRIVAL', initialState: undefined },
  { actingPositionId: 'AP', bayId: 'ap-overflight', stripType: 'OVERFLIGHT', initialState: undefined },
  { actingPositionId: 'CTR', bayId: 'ctr-enroute', stripType: 'ARRIVAL', initialState: undefined },
  { actingPositionId: 'CTR', bayId: 'ctr-overflight', stripType: 'OVERFLIGHT', initialState: undefined },
  { actingPositionId: 'TAC_C2', bayId: 'tac-c2-tasked', stripType: 'MISSION', initialState: undefined },
  { actingPositionId: 'GCI', bayId: 'gci-on-station', stripType: 'MISSION', initialState: 'ON_STATION' },
  { actingPositionId: 'CV_MARSHAL', bayId: 'cv-marshal-stack', stripType: 'CV_RECOVERY', initialState: undefined },
  { actingPositionId: 'CV_PRIFLY', bayId: 'cv-prifly-launch', stripType: 'CV_LAUNCH', initialState: undefined },
];
const originsOf = (id, bays = BAYS) => createStripOriginsFor(id, bays).map(o => ({ stripType: o.stripType, initialState: o.initialState }));
const RUNWAY = { runways: [{ runwayId: '05/23', status: 'OPEN', ends: ['05', '23'] }], activeRunway: '05' };
const kinds = (actions) => actions.map(a => `${a.kind}/${a.label}`);

test('state owners: KONYA_GC works a DEPARTURE at TAXI as GC does', () => {
  assert.equal(canActOnState('KONYA_GC', 'DEPARTURE', 'TAXI'), canActOnState('GC', 'DEPARTURE', 'TAXI'));
  assert.equal(canActOnState('KONYA_GC', 'DEPARTURE', 'TAXI'), true);
});

test('create-strip origins: KONYA_AP originates what AP does, as itself, in its own Bays', () => {
  assert.deepEqual(originsOf('KONYA_AP'), originsOf('AP'));
  assert.deepEqual(originsOf('AP'), [{ stripType: 'ARRIVAL', initialState: undefined }, { stripType: 'OVERFLIGHT', initialState: undefined }]);
  const konya = createStripOriginsFor('KONYA_AP', BAYS);
  assert.ok(konya.every(o => o.actingPositionId === 'KONYA_AP'));
  const own = new Set(BAYS.filter(b => b.positionId === 'KONYA_AP').map(b => b.bayId));
  assert.deepEqual(konya.map(o => o.bayId), ['konya-ap-arrivals', 'konya-ap-transit']);
  assert.ok(konya.every(o => own.has(o.bayId)), 'every origin\'s Bay is the acting Position\'s own');
});

test('create-strip origins: with the shipped Bays, every shipped Position originates what it did before slice 4', () => {
  const bays = shippedBays();
  const got = shippedPositionIds().flatMap(id => createStripOriginsFor(id, bays))
    .map(o => ({ actingPositionId: o.actingPositionId, bayId: o.bayId, stripType: o.stripType, initialState: o.initialState }));
  const key = (o) => `${o.actingPositionId}|${o.bayId}|${o.stripType}`;
  assert.deepEqual(got.sort((a, b) => key(a).localeCompare(key(b))), [...SHIPPED_ORIGINS].sort((a, b) => key(a).localeCompare(key(b))));
});

test('create-strip origins: an SFA Bay with a view is no candidate, so the Arrival origin still resolves', () => {
  assert.equal(createStripOriginsFor('KONYA_AP', BAYS).find(o => o.stripType === 'ARRIVAL')?.bayId, 'konya-ap-arrivals');
  assert.equal(createStripOriginsFor('AP', BAYS).find(o => o.stripType === 'ARRIVAL')?.bayId, 'ap-inbound');
  const onlySfa = BAYS.filter(b => b.bayId !== 'konya-ap-arrivals');
  assert.deepEqual(originsOf('KONYA_AP', onlySfa), [{ stripType: 'OVERFLIGHT', initialState: undefined }], 'the SFA Bay alone is no Arrival origin');
});

test('create-strip origins: no Bay for a row, no origin; two Bays for one row, no pick', () => {
  assert.deepEqual(createStripOriginsFor('KONYA_AP', []), [], 'no snapshot Bays: nothing, never a shipped Bay id');
  assert.deepEqual(originsOf('KONYA_AP', BAYS.filter(b => b.bayId !== 'konya-ap-transit')), [{ stripType: 'ARRIVAL', initialState: undefined }]);
  const twice = [...BAYS, { bayId: 'konya-ap-arrivals-2', positionId: 'KONYA_AP', facilityId: 'KONYA', impliesState: 'INBOUND', rackIds: ['main'] }];
  assert.deepEqual(originsOf('KONYA_AP', twice), [{ stripType: 'OVERFLIGHT', initialState: undefined }]);
});

test('combination: KONYA_LC with KONYA_GC is combined at local', () => {
  assert.equal(isCombinedAtLocal('KONYA_LC', ['KONYA_GC']), true);
  const lc = { positionId: 'KONYA_LC', combinedWith: ['KONYA_GC'], frequencies: [] };
  const gc = { positionId: 'KONYA_GC', combinedWith: ['KONYA_LC'], frequencies: [] };
  assert.deepEqual(combinationOf([lc, gc], ['KONYA_LC', 'KONYA_GC']).positions, ['KONYA_LC', 'KONYA_GC']);
});

test('divert: KONYA_AP is offered it on an inbound arrival as AP is', () => {
  assert.deepEqual(divertOffer(strip('KONYA_AP')), divertOffer(strip('AP')));
  assert.deepEqual(divertOffer(strip('KONYA_AP')), { enabled: true, reason: '' });
});

test('formation: KONYA_AP holds the grant on its own Strip as AP does', () => {
  assert.equal(holdsFormationGrant(strip('KONYA_AP'), ['KONYA_AP']), holdsFormationGrant(strip('AP'), ['AP']));
  assert.equal(holdsFormationGrant(strip('KONYA_AP'), ['KONYA_AP']), true);
});

test('runway status: KONYA_LC is offered what LC is', () => {
  assert.deepEqual(kinds(runwayStatusActionsFor(RUNWAY, ['KONYA_LC'])), kinds(runwayStatusActionsFor(RUNWAY, ['LC'])));
  assert.ok(kinds(runwayStatusActionsFor(RUNWAY, ['KONYA_LC'])).includes('CloseRunway/CLOSE'));
});

test('pattern: KONYA_LC may turn its departure into closed traffic as LC may', () => {
  const dep = (id) => strip(id, { stripType: 'DEPARTURE', state: 'DEPARTED' });
  assert.deepEqual(patternConversionsFor(dep('KONYA_LC'), 'KONYA_LC'), patternConversionsFor(dep('LC'), 'LC'));
  assert.deepEqual(patternConversionsFor(dep('KONYA_LC'), 'KONYA_LC').map(c => c.kind), ['JoinPattern']);
});

test('strip fields: KONYA_GC\'s departure face is GC\'s, 9A-TAXI last', () => {
  assert.deepEqual(compactBlocksFor('DEPARTURE', 'KONYA_GC', null), compactBlocksFor('DEPARTURE', 'GC', null));
  assert.equal(compactBlocksFor('DEPARTURE', 'KONYA_GC', null).at(-1), '9A-TAXI');
});

test('airspace rows: KONYA_AP has AP\'s row', () => {
  assert.deepEqual(airspaceRowOf('KONYA_AP'), airspaceRowOf('AP'));
  assert.equal(airspaceRowOf('KONYA_AP').create, 'OWN');
});

test('airspace entry and Convert to Arrival: KONYA_AP as AP', () => {
  assert.equal(approvesAirspaceEntry('KONYA_AP'), approvesAirspaceEntry('AP'));
  assert.equal(convertsToArrival('KONYA_AP'), convertsToArrival('AP'));
  assert.equal(approvesAirspaceEntry('KONYA_AP'), true);
  assert.equal(convertsToArrival('KONYA_AP'), true);
});

test('SFA: KONYA_AP hands an arrival on a rotating frequency to the final controller as AP does', () => {
  const bay = { sfaPool: [{ rackId: 'r1', mhz: 233.1, use: 'ROTATION' }] };
  const fd = { comms: { workingFrequencyMhz: 233.1 } };
  assert.equal(finalHandoffOffered(strip('KONYA_AP'), fd, ['KONYA_AP'], bay), finalHandoffOffered(strip('AP'), fd, ['AP'], bay));
  assert.equal(finalHandoffOffered(strip('KONYA_AP'), fd, ['KONYA_AP'], bay), true);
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

test('no silent pick: two Positions of one role are not narrowed to the first (DES-ROLES §2)', () => {
  const two = shippedTopology();
  two.find(f => f.facilityId === 'CARRIER').positions.push({ positionId: 'CV_MARSHAL2', role: 'CV_MARSHAL' });
  two.find(f => f.facilityId === 'INCIRLIK').positions.push({ positionId: 'PAR2', role: 'PAR' });
  setFacilityTopology([...two, KONYA]);
  try {
    assert.equal(carrierActingFor('sequencesStack', ['CV_MARSHAL']), 'CV_MARSHAL');
    assert.equal(carrierActingFor('sequencesStack', ['CV_MARSHAL', 'CV_MARSHAL2']), null, 'two Marshals: none chosen');
    assert.equal(carrierActingFor('editsCarrierState', ['CV_MARSHAL', 'CV_PRIFLY']), 'CV_MARSHAL', 'across roles: the pinned order');
    const bay = { positionId: 'AP', sfaPool: [{ rackId: 'r1', mhz: 233.1, use: 'ROTATION' }] };
    const fd = { f1: { comms: { workingFrequencyMhz: 233.1 } }, f2: { comms: { workingFrequencyMhz: 233.1 } } };
    const strips = [{ ownerPositionId: 'PAR', flightDataId: 'f1', state: 'ON_FINAL' }, { ownerPositionId: 'PAR2', flightDataId: 'f2', state: 'ON_FINAL' }];
    assert.equal(sfaRows(bay, strips, id => fd[id])[0].positionId, 'PAR PAR2', 'every owner, not the first');
    assert.equal(sfaRows(bay, [], id => fd[id])[0].positionId, 'AP', 'nobody on it: the Bay\'s own Position');
  } finally {
    setFacilityTopology([...shippedTopology(), KONYA]);
  }
});
