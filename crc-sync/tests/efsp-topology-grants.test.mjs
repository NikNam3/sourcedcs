// The topology never offers a target the rules refuse (DES-ROLES §4.2a; ROLES-S6-S7-QUESTIONS, the supervisor's default
// (a), and the human's ruling of 2026-12-03 that a tower takes the Center's arrival): a facility file whose
// departureHandoff or arrivalFrom names a Position that can hold the replica but whose grant takes no HANDOFF, or whose
// role does not work the state the replica lands in, stops start-up, and setFacilityConfig refuses it
// (src/efsp/topology-grants.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';
import { testfield, groundFacility, centerFacility, writeFacility } from './helpers/fixture-facilities.mjs';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

function dirWith(...configs) {
  const paths = withPaths('efsp-topology-grants-', FACILITIES);
  for (const c of configs) writeFacility(paths.file('facilities'), c);
  return paths;
}
const loadWith = (...configs) => createFacilityConfig({ env: dirWith(...configs).env });
const inboundBay = (positionId) => ({ bayId: `${positionId.toLowerCase()}-inbound`, rackIds: ['main'], impliesState: 'INBOUND' });

const arrivalsBay = (positionId) => ({ bayId: `${positionId.toLowerCase()}-arrivals`, rackIds: ['main'], impliesState: 'HANDED_TO_TOWER' });
const coordinationBay = (positionId) => ({ bayId: `${positionId.toLowerCase()}-coordination`, rackIds: ['main'], view: 'coordination' });

/**
 * TESTFIELD whose LC names CTR in arrivalFrom; `withBay` gives TF_LC a Bay the replica settles in (`bay`, default
 * INBOUND), `withCoordination` the Coordination Bay it is minted in.
 */
function towerTakingFromCtr({ withBay, bay = inboundBay, withCoordination = false }) {
  const tf = testfield({ arrivalFrom: { TF_LC: ['CTR'] } });
  if (withBay) tf.bays.TF_LC.push(bay('TF_LC'));
  if (withCoordination) tf.bays.TF_LC.push(coordinationBay('TF_LC'));
  return tf;
}

test('the shipped files start: their topology offers only Positions that take a HANDOFF', () => {
  const config = loadWith();
  assert.ok(config.getFacilityIds().includes('INCIRLIK'));
});

// The human's ruling (2026-12-03): Center provides approach control at a tower-only field and hands it the arrival.
test('arrivalFrom naming CTR for a tower with an arrivals Bay starts: LC takes the HANDOFF, its replica is HANDED_TO_TOWER', () => {
  const config = loadWith(towerTakingFromCtr({ withBay: true, bay: arrivalsBay, withCoordination: true }));
  assert.ok(config.topology.handoffTargetsFor('CTR', 'ARRIVAL').some(t => t.positionId === 'TF_LC'));
});

// The PROPOSE mints the replica in the target's Coordination Bay and refuses with "no Coordination Bay configured"
// without one (board/coordination.js): the topology would name a target it can never offer.
test('the same tower with no Coordination Bay stops start-up: the PROPOSE would refuse every Strip handed to it', () => {
  assert.throws(() => loadWith(towerTakingFromCtr({ withBay: true, bay: arrivalsBay })),
    (e) => /efsp-facility-testfield\.json/.test(e.message) && /arrivalFrom\.TF_LC names CTR/.test(e.message)
      && /TF_LC \(LC\) has no Coordination Bay/.test(e.message) && /ARRIVAL/.test(e.message));
});

test('departureHandoff naming a second Center with no Coordination Bay stops start-up', () => {
  const center2 = centerFacility('CENTER2', 'CTR2', 6);
  center2.bays.CTR2 = center2.bays.CTR2.filter(b => b.view !== 'coordination');
  assert.throws(() => loadWith(testfield({ departureHandoff: { TF_LC: 'CTR2' } }), center2),
    (e) => /departureHandoff\.TF_LC names CTR2/.test(e.message) && /CTR2 \(CTR\) has no Coordination Bay/.test(e.message)
      && /DEPARTURE/.test(e.message));
});

test('the same second Center with its Coordination Bay starts', () => {
  const config = loadWith(testfield({ departureHandoff: { TF_LC: 'CTR2' } }), centerFacility('CENTER2', 'CTR2', 6));
  assert.deepEqual(config.topology.handoffTargetsFor('TF_LC', 'DEPARTURE'), [{ facilityId: 'CENTER2', positionId: 'CTR2' }]);
});

test('the same tower with a Bay that implies INBOUND stops start-up: it would hold an OVERFLIGHT at INBOUND, which LC does not work', () => {
  assert.throws(() => loadWith(towerTakingFromCtr({ withBay: true })),
    (e) => /efsp-facility-testfield\.json/.test(e.message) && /arrivalFrom\.TF_LC names CTR/.test(e.message)
      && /TF_LC \(LC\) does not work OVERFLIGHT at INBOUND/.test(e.message));
});

test('arrivalFrom naming CTR for a Position whose grant takes no HANDOFF (GC) and that can hold the replica stops start-up', () => {
  const tf = testfield({ arrivalFrom: { TF_GC: ['CTR'] } });
  tf.bays.TF_GC.push(inboundBay('TF_GC'));
  assert.throws(() => loadWith(tf),
    (e) => /efsp-facility-testfield\.json/.test(e.message) && /arrivalFrom\.TF_GC names CTR/.test(e.message)
      && /TF_GC \(GC\) takes no HANDOFF/.test(e.message) && /ARRIVAL/.test(e.message));
});

test('the same entry with no Bay for the replica starts: the topology never offers that tower', () => {
  const config = loadWith(towerTakingFromCtr({ withBay: false }));
  assert.deepEqual(config.topology.handoffTargetsFor('CTR', 'ARRIVAL').filter(t => t.positionId === 'TF_LC'), [{ facilityId: 'TESTFIELD', positionId: 'TF_LC' }],
    'the raw topology names it, but no strip type reaches it (handoffTargets filters by receipt)');
});

test('departureHandoff naming another field\'s tower that can hold an OVERFLIGHT replica stops start-up', () => {
  const other = groundFacility('F2', 'FIELD2', 6);
  other.bays.F2_LC.push(inboundBay('F2_LC'));
  assert.throws(() => loadWith(testfield({ departureHandoff: { TF_LC: 'F2_LC' } }), other),
    (e) => /efsp-facility-testfield\.json/.test(e.message) && /departureHandoff\.TF_LC names F2_LC/.test(e.message) && /OVERFLIGHT/.test(e.message));
});

test('departureHandoff to CTR (it takes a HANDOFF) starts', () => {
  const config = loadWith(testfield({ departureHandoff: { TF_LC: 'CTR' } }));
  assert.deepEqual(config.topology.handoffTargetsFor('TF_LC', 'DEPARTURE'), [{ facilityId: 'CENTER', positionId: 'CTR' }]);
});

test('setFacilityConfig refuses the same change and keeps the old file', () => {
  const config = loadWith(testfield());
  const answer = config.setFacilityConfig(towerTakingFromCtr({ withBay: true }), 'TESTFIELD');
  assert.equal(answer.ok, false);
  assert.equal(answer.reason, 'VALIDATION_ERROR');
  assert.match(answer.detail, /arrivalFrom\.TF_LC names CTR, but TF_LC \(LC\) does not work OVERFLIGHT at INBOUND/);
  assert.equal(config.getFacilityConfig('TESTFIELD').arrivalFrom, undefined);
});

// A TOFI is minted in the partner's Coordination Bay too (board/tofi.js refuses without one).
const shippedTactical = () => JSON.parse(JSON.stringify(require('../config/efsp-facility-tactical.json')));

test('tofiPartners naming a second Center with no Coordination Bay stops start-up', () => {
  const center2 = centerFacility('CENTER2', 'CTR2', 6);
  center2.bays.CTR2 = center2.bays.CTR2.filter(b => b.view !== 'coordination');
  const tactical = shippedTactical();
  tactical.tofiPartners.TAC_C2 = ['CTR', 'CTR2'];
  assert.throws(() => loadWith(tactical, center2),
    (e) => /tofiPartners\.TAC_C2 names CTR2/.test(e.message) && /CTR2 \(CTR\) has no Coordination Bay/.test(e.message));
});

test('the same TOFI partner with its Coordination Bay starts', () => {
  const tactical = shippedTactical();
  tactical.tofiPartners.TAC_C2 = ['CTR', 'CTR2'];
  assert.ok(loadWith(tactical, centerFacility('CENTER2', 'CTR2', 6)).getFacilityIds().includes('CENTER2'));
});
