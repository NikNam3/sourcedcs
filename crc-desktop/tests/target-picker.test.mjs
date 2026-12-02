// The receiver picker's model (bay/target-picker.js; DES-ROLES §4.2a and the human's ruling on its shape): one target
// is the receiver; several across Facilities are a Facility choice then, where that Facility holds several, a receiver
// choice; nothing is ever preselected, and changing the Facility clears the receiver. Pure: no DOM, no topology module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseFacility, choosePosition, targetPickerModel } from '../app/public/js/panels/efsp/bay/target-picker.js';

const ORDER = ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'RANGES'];
const at = (facilityId, positionId) => ({ facilityId, positionId });
const AP = at('INCIRLIK', 'AP');
const MARSHAL = at('CARRIER', 'CV_MARSHAL');

test('one target: the receiver, no picker, sendable', () => {
  const m = targetPickerModel([at('CENTER', 'CTR')], {}, ORDER);
  assert.equal(m.showPicker, false);
  assert.deepEqual(m.selected, at('CENTER', 'CTR'));
  assert.equal(m.sendEnabled, true);
  assert.equal(m.receiverText, null);
});

test('no target: nothing to send', () => {
  const m = targetPickerModel([], {}, ORDER);
  assert.equal(m.showPicker, false);
  assert.equal(m.selected, null);
  assert.equal(m.sendEnabled, false);
});

test('two targets in two Facilities (CTR\'s ARRIVAL): a Facility select, nothing preselected, send disabled', () => {
  const m = targetPickerModel([MARSHAL, AP], {}, ORDER);
  assert.equal(m.showPicker, true);
  assert.equal(m.showFacility, true);
  assert.deepEqual(m.facilities, ['INCIRLIK', 'CARRIER'], 'in the topology\'s display order');
  assert.equal(m.facilityId, null);
  assert.equal(m.showPosition, false);
  assert.equal(m.selected, null);
  assert.equal(m.sendEnabled, false);
  // The chosen Facility holds one target: it is the receiver, shown as text.
  const carrier = targetPickerModel([MARSHAL, AP], chooseFacility({}, 'CARRIER'), ORDER);
  assert.equal(carrier.showPosition, false);
  assert.equal(carrier.receiverText, 'CV_MARSHAL');
  assert.deepEqual(carrier.selected, MARSHAL);
  assert.equal(carrier.sendEnabled, true);
});

test('two targets in one Facility: no Facility select, a receiver select with nothing preselected', () => {
  const targets = [at('TACTICAL', 'TAC_C2'), at('TACTICAL', 'GCI')];
  const m = targetPickerModel(targets, {}, ORDER);
  assert.equal(m.showFacility, false);
  assert.equal(m.facilityId, 'TACTICAL');
  assert.equal(m.showPosition, true);
  assert.deepEqual(m.positions.map(t => t.positionId), ['TAC_C2', 'GCI']);
  assert.equal(m.selected, null);
  assert.equal(m.sendEnabled, false);
  assert.equal(m.receiverText, null);
  const picked = targetPickerModel(targets, choosePosition({}, 'GCI'), ORDER);
  assert.deepEqual(picked.selected, at('TACTICAL', 'GCI'));
  assert.equal(picked.sendEnabled, true);
});

test('changing the Facility clears the receiver; a receiver not in the chosen Facility is no receiver', () => {
  const targets = [AP, at('INCIRLIK', 'PAR'), MARSHAL];
  let chosen = choosePosition(chooseFacility({}, 'INCIRLIK'), 'PAR');
  assert.deepEqual(targetPickerModel(targets, chosen, ORDER).selected, at('INCIRLIK', 'PAR'));
  chosen = chooseFacility(chosen, 'CARRIER');
  assert.equal(chosen.positionId, null);
  chosen = chooseFacility(chosen, 'INCIRLIK');
  const back = targetPickerModel(targets, chosen, ORDER);
  assert.equal(back.showPosition, true);
  assert.equal(back.selected, null, 'the earlier pick is not restored');
  assert.equal(targetPickerModel(targets, { facilityId: 'CARRIER', positionId: 'PAR' }, ORDER).selected.positionId, 'CV_MARSHAL',
    'CARRIER holds one target: that one, not the stale PAR');
  assert.equal(targetPickerModel(targets, { facilityId: 'TACTICAL' }, ORDER).facilityId, null, 'a Facility not among the targets is no choice');
});
