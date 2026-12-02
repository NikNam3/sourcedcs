// The NLA press when a transfer has several receivers (ADR 0172 §3, DES-ROLES §4.2a): crc-sync's `strip.nla` carries
// `transferChoices: [positionId…]`, the press opens the receiver picker instead of sending, and the chosen one goes out
// as InvokeNla's `toPositionId`. Never the first; no choice, no op. Pure: bay/nla-press.js imports nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNKNOWN_FACILITY, nlaPickOp, nlaPress, transferChoiceTargets } from '../app/public/js/panels/efsp/bay/nla-press.js';
import { targetPickerModel } from '../app/public/js/panels/efsp/bay/target-picker.js';

const STATUS = { toState: 'PUSHBACK', transferTo: null, transferChoices: ['TF_GC1', 'TF_GC2'] };

test('a status with transferChoices: the press is a pick of them, in their order, and no op', () => {
  const press = nlaPress(STATUS);
  assert.deepEqual(press, { pick: ['TF_GC1', 'TF_GC2'] });
  assert.equal(press.send, undefined);
});

test('choosing one builds InvokeNla with that toPositionId', () => {
  assert.deepEqual(nlaPickOp(STATUS, 'TF_GC2'), { kind: 'InvokeNla', toPositionId: 'TF_GC2' });
});

test('no choice, or one the status does not offer, builds nothing (never the first)', () => {
  assert.equal(nlaPickOp(STATUS, null), null);
  assert.equal(nlaPickOp(STATUS, ''), null);
  assert.equal(nlaPickOp(STATUS, 'TF_LC'), null);
  assert.equal(nlaPickOp({ toState: 'TAXI', transferTo: 'TF_GC1' }, 'TF_GC1'), null, 'a status without choices is no pick');
});

test('a status without transferChoices sends at once, as before', () => {
  assert.deepEqual(nlaPress({ toState: 'TAXI', transferTo: 'TF_GC1' }), { send: { kind: 'InvokeNla' } });
  assert.deepEqual(nlaPress({ toState: 'TAXI' }), { send: { kind: 'InvokeNla' } });
  assert.deepEqual(nlaPress({ toState: 'TAXI', transferChoices: [] }), { send: { kind: 'InvokeNla' } }, 'an empty list is no choice');
  assert.deepEqual(nlaPress(null), { send: { kind: 'InvokeNla' } });
});

test('the press copies the list: the status is not shared with the picker', () => {
  const press = nlaPress(STATUS);
  press.pick.push('X');
  assert.deepEqual(STATUS.transferChoices, ['TF_GC1', 'TF_GC2']);
});

const HOMES = { TF_GC1: 'TF_A', TF_GC2: 'TF_A', TF_CTR: 'TF_B' };
const facilityOf = (p) => HOMES[p] || null;

test('the choices become picker targets by their Facility; one the topology does not know is kept, under the unknown Facility', () => {
  assert.deepEqual(transferChoiceTargets(['TF_GC1', 'TF_CTR', 'TF_GHOST'], facilityOf), [
    { facilityId: 'TF_A', positionId: 'TF_GC1' },
    { facilityId: 'TF_B', positionId: 'TF_CTR' },
    { facilityId: UNKNOWN_FACILITY, positionId: 'TF_GHOST' },
  ]);
  assert.deepEqual(transferChoiceTargets(null, facilityOf), []);
});

test('picker: two choices in one Facility are a receiver select, nothing preselected; the unknown Facility goes last', () => {
  const one = targetPickerModel(transferChoiceTargets(['TF_GC1', 'TF_GC2'], facilityOf), {}, ['TF_A', 'TF_B']);
  assert.equal(one.showFacility, false);
  assert.equal(one.showPosition, true);
  assert.equal(one.selected, null);
  assert.equal(one.sendEnabled, false);
  const mixed = targetPickerModel(transferChoiceTargets(['TF_GHOST', 'TF_GC1', 'TF_CTR'], facilityOf), {}, ['TF_A', 'TF_B']);
  assert.deepEqual(mixed.facilities, ['TF_A', 'TF_B', UNKNOWN_FACILITY]);
  assert.equal(mixed.facilityId, null);
  assert.equal(mixed.selected, null);
});

test('before the topology arrives every choice is unknown: one Facility, a receiver select, still no preselection', () => {
  const m = targetPickerModel(transferChoiceTargets(['TF_GC1', 'TF_GC2'], () => null), {}, []);
  assert.equal(m.showFacility, false);
  assert.equal(m.showPosition, true);
  assert.equal(m.selected, null);
});
