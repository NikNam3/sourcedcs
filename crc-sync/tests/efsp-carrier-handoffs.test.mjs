import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TRIGGER_TYPES, CARRIER_HANDOFFS, validateCarrierHandoff as validateByRole, laneFor, assignLanes,
} from '../src/efsp/carrier/handoffs.js';
import { createRequire } from 'node:module';

// The rows name roles (docs/wip/DES-ROLES.md §4.2): the shipped files' roles check each Position.
const shippedConfig = createRequire(import.meta.url)('../src/efsp/facility-config.js').createFacilityConfig();
const { roleOf, facilityOf } = shippedConfig;
const validateCarrierHandoff = (kind, args) => validateByRole(kind, args && { ...args, roleOf, facilityOf });
// The lanes in feed order: the carrier file's receivers (docs/adr/0172 §3).
const LANES = shippedConfig.feedOrder('CARRIER', 'CV_APP');
import { deriveStack } from '../src/efsp/carrier/marshal-stack.js';
import nla from '../src/efsp/nla.js';

// docs/adr/0156: the carrier handoffs, one row each, every one a controller gesture.

test('the ADR 0156/0157 handoffs: the table, the buttons\' labels, nothing else', () => {
  assert.deepEqual(Object.keys(CARRIER_HANDOFFS).sort(), ['ABORT_TO_STACK', 'BOLTER', 'CASE_I_BOLTER', 'CASE_I_TO_PRIFLY', 'CASE_I_TRAPPED', 'COMMENCE',
    'DEPARTURE_TO_MARSHAL', 'LAUNCH_TO_DEPARTURE', 'LAUNCH_TO_MARSHAL', 'RETURN_TO_STACK', 'TO_APPROACH', 'TRAPPED']);
  const labels = Object.fromEntries(Object.entries(CARRIER_HANDOFFS).map(([k, r]) => [k, r.label]));
  assert.deepEqual(labels, {
    LAUNCH_TO_DEPARTURE: 'LAUNCHED', LAUNCH_TO_MARSHAL: 'TO MARSHAL', DEPARTURE_TO_MARSHAL: 'TO MARSHAL', COMMENCE: 'COMMENCE',
    TO_APPROACH: 'TO APPR', CASE_I_TO_PRIFLY: 'SGNL C', RETURN_TO_STACK: 'BACK TO STACK', ABORT_TO_STACK: 'ABORT TO CASE II/III',
    TRAPPED: 'TRAPPED', BOLTER: 'BOLTER', CASE_I_TRAPPED: 'TRAPPED', CASE_I_BOLTER: 'BOLTER',
  });
  for (const r of Object.values(CARRIER_HANDOFFS)) {
    assert.ok(TRIGGER_TYPES.includes(r.trigger));
    assert.ok(Object.isFrozen(r));
    assert.ok(nla.STATES_BY_STRIP_TYPE[r.stripType], r.label);
    for (const st of r.states) assert.ok(nla.STATES_BY_STRIP_TYPE[r.stripType].includes(st), `${r.label}/${st}`);
    assert.ok(nla.STATES_BY_STRIP_TYPE[r.toStripType].includes(r.toState), r.label);
    assert.equal(Object.keys(r).some((k) => /freq/i.test(k)), false, 'no handoff carries a frequency');
  }
  // A launch handed to the Marshal becomes the recovery in place.
  for (const k of ['LAUNCH_TO_MARSHAL', 'DEPARTURE_TO_MARSHAL']) {
    assert.deepEqual([CARRIER_HANDOFFS[k].stripType, CARRIER_HANDOFFS[k].toStripType, CARRIER_HANDOFFS[k].toState, CARRIER_HANDOFFS[k].stackEffect],
      ['CV_LAUNCH', 'CV_RECOVERY', 'STACK', 'APPEND'], k);
  }
  // A trap is the inverse of the handoff to the Marshal: the recovery becomes the launch on deck, out of the stack (ADR 0157).
  for (const k of ['TRAPPED', 'CASE_I_TRAPPED']) {
    assert.deepEqual([CARRIER_HANDOFFS[k].stripType, CARRIER_HANDOFFS[k].toStripType, CARRIER_HANDOFFS[k].toState, CARRIER_HANDOFFS[k].stackEffect],
      ['CV_RECOVERY', 'CV_LAUNCH', 'ON_DECK', 'REMOVE_NO_CLOSE_UP'], k);
  }
  assert.deepEqual([...CARRIER_HANDOFFS.TRAPPED.to], ['CV_PRIFLY']);
  assert.equal(CARRIER_HANDOFFS.CASE_I_TRAPPED.to, 'SAME', 'Case I: PriFly already has it');
  // A bolter keeps the Strip where it is: the lane's pattern, or PriFly's Signal Charlie.
  assert.deepEqual([CARRIER_HANDOFFS.BOLTER.to, CARRIER_HANDOFFS.BOLTER.toState, [...CARRIER_HANDOFFS.BOLTER.states]], ['SAME', 'CV_PATTERN', ['BULLSEYE', 'CV_PATTERN']]);
  assert.deepEqual([CARRIER_HANDOFFS.CASE_I_BOLTER.to, CARRIER_HANDOFFS.CASE_I_BOLTER.toState], ['SAME', 'SIGNAL_CHARLIE']);
  assert.equal(CARRIER_HANDOFFS.CASE_I_TO_PRIFLY.toState, 'SIGNAL_CHARLIE', 'Case I has no pattern');
  assert.deepEqual([...CARRIER_HANDOFFS.ABORT_TO_STACK.states], ['STACK', 'SIGNAL_CHARLIE']);
  // Back to stack is not offered once the flight is at BULLSEYE or in the pattern.
  assert.deepEqual([...CARRIER_HANDOFFS.RETURN_TO_STACK.states], ['COMMENCED', 'FINAL_APPROACH', 'DIRTY']);
});

test('validateCarrierHandoff: whose Case each row reads, and who sends it to whom', () => {
  const ok = (kind, a) => assert.equal(validateCarrierHandoff(kind, a).ok, true, `${kind} ${JSON.stringify(a)}`);
  const refuse = (kind, a, re) => {
    const r = validateCarrierHandoff(kind, a);
    assert.equal(r.ok, false, `${kind} ${JSON.stringify(a)}`);
    assert.equal(r.reason, 'VALIDATION_ERROR');
    if (re) assert.match(r.detail, re);
  };
  ok('LAUNCH_TO_DEPARTURE', { shipCase: 'III', fromPositionId: 'CV_PRIFLY', toPositionId: 'CV_DEP' });
  ok('LAUNCH_TO_DEPARTURE', { shipCase: 'II', fromPositionId: 'CV_PRIFLY', toPositionId: 'CV_DEP' });
  refuse('LAUNCH_TO_DEPARTURE', { shipCase: 'I', fromPositionId: 'CV_PRIFLY', toPositionId: 'CV_DEP' }, /ship is in Case I/);
  ok('LAUNCH_TO_MARSHAL', { shipCase: 'I', fromPositionId: 'CV_PRIFLY', toPositionId: 'CV_MARSHAL' });
  refuse('LAUNCH_TO_MARSHAL', { shipCase: 'III', fromPositionId: 'CV_PRIFLY', toPositionId: 'CV_MARSHAL' });
  for (const c of ['I', 'II', 'III']) ok('DEPARTURE_TO_MARSHAL', { shipCase: c, fromPositionId: 'CV_DEP', toPositionId: 'CV_MARSHAL' });
  // A recovery reads the flight's Case, not the ship's.
  ok('COMMENCE', { shipCase: 'I', flightCase: 'III', fromPositionId: 'CV_MARSHAL' });
  refuse('COMMENCE', { shipCase: 'III', flightCase: 'I', fromPositionId: 'CV_MARSHAL' }, /flight is flying Case I/);
  ok('TO_APPROACH', { flightCase: 'II', fromPositionId: 'CV_MARSHAL', toPositionId: 'CV_APP2' });
  refuse('TO_APPROACH', { flightCase: 'II', fromPositionId: 'CV_MARSHAL', toPositionId: 'CV_PRIFLY' }, /goes to CV_APP, not CV_PRIFLY/);
  refuse('TO_APPROACH', { flightCase: 'III', fromPositionId: 'CV_APP1', toPositionId: 'CV_APP2' }, /sent by CV_MARSHAL/);
  ok('CASE_I_TO_PRIFLY', { shipCase: 'III', flightCase: 'I', fromPositionId: 'CV_MARSHAL', toPositionId: 'CV_PRIFLY' });
  for (const p of ['CV_MARSHAL', 'CV_APP1', 'CV_APP2']) ok('RETURN_TO_STACK', { flightCase: 'III', fromPositionId: p, toPositionId: 'CV_MARSHAL' });
  refuse('RETURN_TO_STACK', { flightCase: 'III', fromPositionId: 'CV_PRIFLY', toPositionId: 'CV_MARSHAL' });
  // Abort: a Case I flight, while the ship is in II or III.
  ok('ABORT_TO_STACK', { shipCase: 'II', flightCase: 'I', fromPositionId: 'CV_MARSHAL', toPositionId: 'CV_MARSHAL' });
  refuse('ABORT_TO_STACK', { shipCase: 'I', flightCase: 'I', fromPositionId: 'CV_MARSHAL', toPositionId: 'CV_MARSHAL' }, /ship is in Case I/);
  refuse('ABORT_TO_STACK', { shipCase: 'III', flightCase: 'III', fromPositionId: 'CV_MARSHAL', toPositionId: 'CV_MARSHAL' }, /Case I flight/);
  // TRAPPED / BOLTER (ADR 0157): the lane in Case II/III, PriFly in Case I
  ok('TRAPPED', { flightCase: 'III', fromPositionId: 'CV_APP1', toPositionId: 'CV_PRIFLY' });
  refuse('TRAPPED', { flightCase: 'III', fromPositionId: 'CV_APP1', toPositionId: 'CV_MARSHAL' }, /goes to CV_PRIFLY/);
  refuse('TRAPPED', { flightCase: 'I', fromPositionId: 'CV_APP1', toPositionId: 'CV_PRIFLY' }, /flight is flying Case I/);
  ok('BOLTER', { flightCase: 'II', fromPositionId: 'CV_APP2' });
  refuse('BOLTER', { flightCase: 'II', fromPositionId: 'CV_APP2', toPositionId: 'CV_PRIFLY' }, /stays with CV_APP2/);
  ok('CASE_I_TRAPPED', { shipCase: 'III', flightCase: 'I', fromPositionId: 'CV_PRIFLY' });
  ok('CASE_I_BOLTER', { shipCase: 'III', flightCase: 'I', fromPositionId: 'CV_PRIFLY' });
  refuse('CASE_I_TRAPPED', { flightCase: 'I', fromPositionId: 'CV_MARSHAL' }, /sent by CV_PRIFLY/);
  refuse('HANDOFF', { shipCase: 'III', fromPositionId: 'CV_MARSHAL' }, /unknown/);
  refuse('toString', { shipCase: 'III', fromPositionId: 'CV_MARSHAL' }, /unknown/);
  assert.equal(validateCarrierHandoff(undefined).ok, false, 'never throws');
});

test('laneFor alternates, falls back to the staffed lane, and is null when neither is', () => {
  const lanes = LANES;
  assert.equal(laneFor(0, { lanes }), 'CV_APP1');
  assert.equal(laneFor(1, { lanes }), 'CV_APP2');
  assert.equal(laneFor(2, { lanes }), 'CV_APP1');
  const onlyApp1 = { lanes, isStaffed: (p) => p === 'CV_APP1' };
  assert.equal(laneFor(1, onlyApp1), 'CV_APP1');
  assert.equal(laneFor(0, { lanes, isStaffed: (p) => p === 'CV_APP2' }), 'CV_APP2');
  assert.equal(laneFor(0, { lanes, isStaffed: () => false }), null);
  assert.equal(laneFor(0, { lanes, isStaffed: () => { throw new Error('x'); } }), null, 'never throws');
  assert.equal(laneFor(-1, { lanes }), null);
  assert.equal(laneFor(1.5, { lanes }), null);
});

test('assignLanes: every entry in push order, a commenced one keeping its lane; gaps do not count', () => {
  const stack = {
    stackId: 'MAIN', hullId: 'CVN-72',
    entries: [
      { flightDataId: 'a', stackIndex: 0, status: 'PUSHED' },
      { flightDataId: 'b', stackIndex: 1, status: 'HOLDING' },
      { flightDataId: 'c', stackIndex: 3, status: 'HOLDING' },
      { flightDataId: 'd', stackIndex: 4, status: 'HOLDING' },
    ],
  };
  const lanes = assignLanes(deriveStack(stack, { caseValue: 'III' }), { lanes: LANES });
  assert.deepEqual(lanes, [
    { flightDataId: 'a', pushOrdinal: 0, lane: 'CV_APP1' },
    { flightDataId: 'b', pushOrdinal: 1, lane: 'CV_APP2' },
    { flightDataId: 'c', pushOrdinal: 2, lane: 'CV_APP1' },
    { flightDataId: 'd', pushOrdinal: 3, lane: 'CV_APP2' },
  ]);
  assert.deepEqual(assignLanes(null), []);
});
