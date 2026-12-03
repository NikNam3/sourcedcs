// The topology never offers a target the PROPOSE refuses (DES-ROLES §4.2a): a HANDOFF replica is minted in the
// receiving Position's Coordination Bay (board/coordination.js, "no Coordination Bay configured"), so receipt-bay.js's
// canReceive, and with it handoffTargets and the snapshot's `receives`, also asks for that Bay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { canReceive, receivedStripTypes } = require('../src/efsp/receipt-bay.js');
const { handoffTargetsOf } = require('../src/efsp/facility-rules.js');

const arrivals = { bayId: 'x-lc-arrivals', rackIds: ['main'], impliesState: 'HANDED_TO_TOWER' };
const coordinationBay = { bayId: 'x-lc-coordination', rackIds: ['main'], view: 'coordination' };

test('a tower with an arrivals Bay and a Coordination Bay can receive an ARRIVAL', () => {
  assert.equal(canReceive({ bays: [arrivals, coordinationBay], role: 'LC', stripType: 'ARRIVAL' }), true);
  assert.deepEqual(receivedStripTypes({ bays: [arrivals, coordinationBay], role: 'LC' }), ['ARRIVAL']);
});

test('the same tower with no Coordination Bay receives nothing: the PROPOSE would refuse it', () => {
  assert.equal(canReceive({ bays: [arrivals], role: 'LC', stripType: 'ARRIVAL' }), false);
  assert.deepEqual(receivedStripTypes({ bays: [arrivals], role: 'LC' }), []);
});

test('a Coordination Bay alone is not enough: the replica needs a Bay to settle in on ACCEPT', () => {
  assert.equal(canReceive({ bays: [coordinationBay], role: 'LC', stripType: 'ARRIVAL' }), false);
});

test('handoffTargets leaves out a topology target with no Coordination Bay', () => {
  const bays = { WITH_LC: [arrivals, coordinationBay], BARE_LC: [arrivals] };
  const facilityConfig = {
    topology: { handoffTargetsFor: () => [{ facilityId: 'A', positionId: 'WITH_LC' }, { facilityId: 'B', positionId: 'BARE_LC' }] },
    getBaysFor: (positionId) => bays[positionId],
    roleOf: () => 'LC',
  };
  assert.deepEqual(handoffTargetsOf(facilityConfig)('CTR', 'ARRIVAL'), [{ facilityId: 'A', positionId: 'WITH_LC' }]);
});
