// The client with any number of carriers (crc-sync DES-ROLES §4.3a, ROLES-PLAN-S5 C1/C3): each hull view names its
// Facility; a Strip reads its own carrier; a read naming no carrier is about none once there are two; each carrier's lanes,
// labels and buttons come from its facility file, through the topology.
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/client-env.mjs';
import * as cs from '../app/public/js/panels/efsp/carrier-state.js';
import { applyEfspSnapshot } from '../app/public/js/panels/efsp/efsp-state.js';
import { carrierLanes } from '../app/public/js/panels/efsp/carrier-lanes.js';
import { feedOrder } from '../app/public/js/panels/efsp/facility-topology.js';
import { twoCarrierSnapshotParts, hullView } from './helpers/two-carrier-topology.mjs';

applyEfspSnapshot({ ...twoCarrierSnapshotParts(), strips: [], flightDataList: [], positions: [] });

test('two carriers: each Facility\'s own view; a read naming none is about none', () => {
  cs.applyEfspCarrierSnapshot({ carriers: [hullView('CVN-72', 'CARRIER', 'I'), hullView('CVN-73', 'CARRIER2', 'III')] });
  assert.equal(cs.carrierForFacility('CARRIER2').hullId, 'CVN-73');
  assert.equal(cs.isCarrierFacility('CARRIER'), true);
  assert.equal(cs.isCarrierFacility('INCIRLIK'), false);
  assert.equal(cs.getEfspCarrier(), null, 'two carriers: never the first');
  assert.equal(cs.getEfspCarrier('CVN-73').facilityId, 'CARRIER2');
  assert.deepEqual(cs.carrierViews().map(v => v.hullId), ['CVN-72', 'CVN-73']);
  assert.equal(cs.carrierCaseValue(), null);
  assert.equal(cs.carrierCaseValue(cs.carrierForFacility('CARRIER2')), 'III');
  cs._resetEfspCarrierStateForTest();
});

test('a Strip reads its own carrier: the Case of a launch on deck is its ship\'s', () => {
  cs.applyEfspCarrierSnapshot({ carriers: [hullView('CVN-72', 'CARRIER', 'I'), hullView('CVN-73', 'CARRIER2', 'III')] });
  const onDeck = (owner, facilityId) => ({ stripType: 'CV_LAUNCH', state: 'ON_DECK', ownerPositionId: owner, facilityId });
  assert.equal(cs.carrierOfStrip(onDeck('C2_CV_PRIFLY', 'CARRIER2')).hullId, 'CVN-73');
  assert.equal(cs.carrierOfStrip(onDeck('C2_CV_PRIFLY')).hullId, 'CVN-73', 'no facilityId: its owner\'s Facility');
  assert.equal(cs.carrierFlightCase(onDeck('C2_CV_PRIFLY', 'CARRIER2')), 'III');
  assert.equal(cs.carrierFlightCase(onDeck('CV_PRIFLY', 'CARRIER')), 'I');
  assert.equal(cs.carrierOfStrip({ stripType: 'ARRIVAL', ownerPositionId: 'LC', facilityId: 'INCIRLIK' }), null);
  cs._resetEfspCarrierStateForTest();
});

test('one carrier: a read naming none is that one (unique by configuration)', () => {
  cs.applyEfspCarrierSnapshot({ carriers: [hullView('CVN-72', 'CARRIER', 'II')] });
  assert.equal(cs.getEfspCarrier().hullId, 'CVN-72');
  assert.equal(cs.carrierCaseValue(), 'II');
  cs._resetEfspCarrierStateForTest();
});

test('each carrier\'s lanes are its own facility file\'s: feed order, label, picture letter, button', () => {
  assert.deepEqual(feedOrder('CARRIER2', 'CV_APP'), ['C2_CV_APP1', 'C2_CV_APP2']);
  assert.equal(feedOrder('INCIRLIK', 'CV_APP'), null);
  assert.deepEqual(carrierLanes('CARRIER'), [
    { positionId: 'CV_APP1', label: 'APP 1', letter: 'A', button: 15 },
    { positionId: 'CV_APP2', label: 'APP 2', letter: 'B', button: 17 },
  ]);
  assert.deepEqual(carrierLanes('CARRIER2').map(l => [l.positionId, l.letter, l.button]), [['C2_CV_APP1', 'A', 15], ['C2_CV_APP2', 'B', 17]]);
  assert.deepEqual(carrierLanes('INCIRLIK'), []);
  assert.deepEqual(carrierLanes(null), []);
});

// ── which carrier the panels are for (carrier-focus.js, ROLES-PLAN-S5 C2) ──
const focus = await import('../app/public/js/panels/efsp/carrier-focus.js');
const { carrierPickerEl } = await import('../app/public/js/panels/efsp/carrier-picker.js');
const { sendCarrier } = await import('../app/public/js/panels/efsp/carrier-send.js');
const signedOn = await import('../app/public/js/panels/efsp/signed-on-state.js');

function twoShips() {
  focus._resetCarrierFocusForTest();
  for (const f of signedOn.signedOnFacilityIds()) signedOn.setSignedOnAt(f, []);
  cs.applyEfspCarrierSnapshot({ carriers: [hullView('CVN-72', 'CARRIER', 'I'), hullView('CVN-73', 'CARRIER2', 'III')] });
}

test('acting at one carrier: the panels are for that one, with no picker', () => {
  twoShips();
  signedOn.setSignedOnAt('CARRIER2', ['C2_CV_MARSHAL']);
  assert.deepEqual(focus.carrierChoices().map(v => v.hullId), ['CVN-73']);
  assert.equal(focus.focusedCarrier().hullId, 'CVN-73');
  assert.deepEqual(focus.actingAtCarrier(), ['C2_CV_MARSHAL']);
  assert.equal(carrierPickerEl(), null);
});

test('acting at two carriers, or at none: a pick, never the first; the pick is kept while it is a choice', () => {
  twoShips();
  assert.equal(focus.carrierChoices().length, 2, 'acting at none: every carrier is a choice');
  assert.equal(focus.focusedCarrier(), null);
  assert.ok(carrierPickerEl(), 'the picker is drawn');
  assert.equal(sendCarrier('sequencesStack', { kind: 'Delta', minutes: 1 }), false, 'nothing is sent to no carrier');
  signedOn.setSignedOnAt('CARRIER', ['CV_MARSHAL']);
  signedOn.setSignedOnAt('CARRIER2', ['C2_CV_MARSHAL']);
  assert.equal(focus.focusedCarrier(), null);
  focus.setCarrierFocus('CVN-73');
  assert.equal(focus.focusedCarrier().hullId, 'CVN-73');
  assert.deepEqual(focus.actingAtCarrier(), ['C2_CV_MARSHAL']);
  signedOn.setSignedOnAt('CARRIER2', []);
  assert.equal(focus.focusedCarrier().hullId, 'CVN-72', 'the pick is no longer a choice: the only one left');
  for (const f of signedOn.signedOnFacilityIds()) signedOn.setSignedOnAt(f, []);
  cs._resetEfspCarrierStateForTest();
});
