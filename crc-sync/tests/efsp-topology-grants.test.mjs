// The topology never offers a target the rules refuse (DES-ROLES §4.2a; ROLES-S6-S7-QUESTIONS, the supervisor's default
// (a)): a facility file whose departureHandoff or arrivalFrom names a Position that can hold the replica but whose grant
// takes no HANDOFF stops start-up, and setFacilityConfig refuses it (src/efsp/topology-grants.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';
import { testfield, groundFacility, writeFacility } from './helpers/fixture-facilities.mjs';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

function dirWith(...configs) {
  const paths = withPaths('efsp-topology-grants-', FACILITIES);
  for (const c of configs) writeFacility(paths.file('facilities'), c);
  return paths;
}
const loadWith = (...configs) => createFacilityConfig({ env: dirWith(...configs).env });
const inboundBay = (positionId) => ({ bayId: `${positionId.toLowerCase()}-inbound`, rackIds: ['main'], impliesState: 'INBOUND' });

/** TESTFIELD whose LC names CTR in arrivalFrom; `withBay` gives TF_LC a Bay the ARRIVAL replica settles in. */
function towerTakingFromCtr({ withBay }) {
  const tf = testfield({ arrivalFrom: { TF_LC: ['CTR'] } });
  if (withBay) tf.bays.TF_LC.push(inboundBay('TF_LC'));
  return tf;
}

test('the shipped files start: their topology offers only Positions that take a HANDOFF', () => {
  const config = loadWith();
  assert.ok(config.getFacilityIds().includes('INCIRLIK'));
});

test('arrivalFrom naming CTR for a tower with a Bay for the replica stops start-up, naming the file and the key', () => {
  assert.throws(() => loadWith(towerTakingFromCtr({ withBay: true })),
    (e) => /efsp-facility-testfield\.json/.test(e.message) && /arrivalFrom\.TF_LC names CTR/.test(e.message)
      && /TF_LC \(LC\) takes no HANDOFF/.test(e.message) && /ARRIVAL/.test(e.message));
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
  assert.match(answer.detail, /arrivalFrom\.TF_LC names CTR/);
  assert.equal(config.getFacilityConfig('TESTFIELD').arrivalFrom, undefined);
});
