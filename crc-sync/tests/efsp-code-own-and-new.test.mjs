import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

// V26-PLAN-1 Task 2b (human, 2026-12-03): a controller may type their own code into Block 5 and is refused
// (CODE_IN_USE, naming the flight) when another flight holds it, or ask for a new random one (NewCode: an emptied
// Block 5 + Enter on an IFR Strip). This replaces D23's warning for a controller-typed code only; the system paths that
// share a code on purpose (ADR 0023, ADR 0099, the ATO's Mode 3) keep sharing. By hand only RESERVED_CODES are refused.

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-own-code-'));
for (const [k, v] of Object.entries({
  CRCSYNC_EFSP_FACILITY_DIR: 'facilities',
  CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: 'board.json',
  CRCSYNC_EFSP_MUTATION_LOG_PATH: 'mutations.jsonl',
})) process.env[k] = path.join(tmpDir, v);

const { createEfsp } = await import('../src/efsp/index.js');
const { CodeAllocator, isAutoAssignable } = await import('../src/efsp/code-allocator.js');
const { isSharedCode } = await import('../src/efsp/us-special-codes.js');
const { REFUSAL_CODES } = await import('../src/efsp/refusal-codes.js');
const { freshEfsp, mustAct, act, DEPARTURE_FLIGHT_DATA } = await import('./helpers/efsp-scenario.mjs');

const STAFF = { OPS: 'INCIRLIK', CD: 'INCIRLIK', AP: 'INCIRLIK', JTAC: 'TACTICAL' };
const create = (efsp, c, callsign) => mustAct(efsp, c.OPS, 'OPS', null, {
  kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE', flightData: { ...DEPARTURE_FLIGHT_DATA, callsign },
});
const codeOf = (efsp, strip) => efsp.flightDataStore.getFlightData(strip.flightDataId).identity.beaconAssigned;
const fresh = (efsp, strip) => efsp.boardStoreFor('INCIRLIK').getStrip(strip.stripId);

/** A free code the allocator could have drawn, held by nobody. */
function freeCode(efsp) {
  for (let n = 0o1000; n < 0o7000; n++) {
    const code = n.toString(8).padStart(4, '0');
    if (isAutoAssignable(code) && !efsp.flightDataStore.codeAllocator.isAllocated(code)) return code;
  }
  throw new Error('no free code');
}

test('CODE_IN_USE is a refusal code', () => {
  assert.ok(REFUSAL_CODES.includes('CODE_IN_USE'));
});

test('a controller types a free code: it is the flight\'s, and the old one is released', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFF);
  const strip = create(efsp, c, 'VIPER1');
  const old = codeOf(efsp, strip);
  const code = freeCode(efsp);
  mustAct(efsp, c.OPS, 'OPS', strip, { kind: 'SetBlock', blockId: '5', value: code });
  assert.equal(codeOf(efsp, strip), code);
  assert.equal(efsp.flightDataStore.codeAllocator.holderOf(code), strip.flightDataId);
  assert.equal(efsp.flightDataStore.codeAllocator.isAllocated(old), false);
});

test('a controller types a code another flight holds: CODE_IN_USE naming that flight, and the Strip keeps its code', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFF);
  const a = create(efsp, c, 'AAA1111');
  const b = create(efsp, c, 'BBB2222');
  const bCode = codeOf(efsp, b);
  const ack = act(efsp, c.OPS, 'OPS', b, { kind: 'SetBlock', blockId: '5', value: codeOf(efsp, a) });
  assert.equal(ack.ok, false);
  assert.equal(ack.reason, 'CODE_IN_USE');
  assert.equal(ack.detail, 'AAA1111');
  assert.equal(codeOf(efsp, b), bCode);
  assert.equal(efsp.flightDataStore.codeAllocator.holderOf(bCode), b.flightDataId);
  assert.equal(efsp.flightDataStore.codeAllocator.holderOf(codeOf(efsp, a)), a.flightDataId);
});

test('a reserved code is still VALIDATION_ERROR; 1200 and 4000 are still typed by hand', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFF);
  let strip = create(efsp, c, 'VIPER1');
  const ack = act(efsp, c.OPS, 'OPS', strip, { kind: 'SetBlock', blockId: '5', value: '7500' });
  assert.equal(ack.reason, 'VALIDATION_ERROR');
  strip = mustAct(efsp, c.OPS, 'OPS', strip, { kind: 'SetBlock', blockId: '5', value: '4000' });
  assert.equal(codeOf(efsp, strip), '4000');
  mustAct(efsp, c.OPS, 'OPS', strip, { kind: 'SetBlock', blockId: '5', value: '1200' });
  assert.equal(codeOf(efsp, strip), '1200');
});

test('a non-discrete special code (1200, 4000) two flights squawk at once is not refused', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFF);
  const a = create(efsp, c, 'AAA1111');
  const b = create(efsp, c, 'BBB2222');
  mustAct(efsp, c.OPS, 'OPS', a, { kind: 'SetBlock', blockId: '5', value: '4000' });
  mustAct(efsp, c.OPS, 'OPS', b, { kind: 'SetBlock', blockId: '5', value: '4000' });
  assert.equal(codeOf(efsp, b), '4000');
});

test('the allocator: a held code refused only when a controller typed it; the system paths keep the D23 warning', () => {
  const alloc = new CodeAllocator();
  alloc.reassign('fd-1', '2345', null);
  assert.deepEqual(alloc.validateAssignment('2345', 'fd-2', { controllerEntered: true, callsignOf: () => 'COLT1' }),
    { ok: false, reason: 'CODE_IN_USE', detail: 'COLT1' });
  assert.deepEqual(alloc.validateAssignment('2345', 'fd-2'), { ok: true, warning: 'DUPLICATE_IGNORED_WARNING' });
  assert.deepEqual(alloc.validateAssignment('2345', 'fd-1', { controllerEntered: true }), { ok: true });
});

test('NewCode gives a different, auto-assignable code and frees the old one', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFF);
  const strip = create(efsp, c, 'VIPER1');
  const old = codeOf(efsp, strip);
  const ackStrip = mustAct(efsp, c.OPS, 'OPS', strip, { kind: 'NewCode' });
  const code = codeOf(efsp, strip);
  assert.notEqual(code, old);
  assert.equal(isAutoAssignable(code), true);
  assert.equal(efsp.flightDataStore.codeAllocator.holderOf(code), strip.flightDataId);
  assert.equal(efsp.flightDataStore.codeAllocator.isAllocated(old), false);
  assert.ok(efsp.flightDataStore.codeAllocator.recentlyReleased.some(e => e.code === old), 'the old code waits 60 min');
  assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).provenance['identity.beaconAssigned'], 'COMPUTER_GENERATED');
  assert.ok(ackStrip.rev > strip.rev);
  const entry = efsp.mutationLog.readAll().find(e => e.op === 'NewCode');
  assert.equal(entry.assignedCode, code);
  assert.equal(entry.releasedCode, old);
});

test('NewCode on a flight with a hand-typed code gives it a drawn one', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFF);
  let strip = create(efsp, c, 'VIPER1');
  strip = mustAct(efsp, c.OPS, 'OPS', strip, { kind: 'SetBlock', blockId: '5', value: '4000' });
  mustAct(efsp, c.OPS, 'OPS', strip, { kind: 'NewCode' });
  assert.equal(isAutoAssignable(codeOf(efsp, strip)), true);
});

test('NewCode by a Position that may not edit the beacon block is refused', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFF);
  const strip = create(efsp, c, 'VIPER1');
  const old = codeOf(efsp, strip);
  const ack = act(efsp, c.JTAC, 'JTAC', fresh(efsp, strip), { kind: 'NewCode' });
  assert.equal(ack.ok, false);
  assert.equal(ack.reason, 'PERMISSION_DENIED');
  assert.equal(codeOf(efsp, strip), old);
});

test('NewCode on a dropped Strip is refused', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFF);
  let strip = create(efsp, c, 'VIPER1');
  strip = mustAct(efsp, c.OPS, 'OPS', strip, { kind: 'DropStrip' });
  const ack = act(efsp, c.OPS, 'OPS', strip, { kind: 'NewCode' });
  assert.equal(ack.ok, false);
  assert.equal(ack.reason, 'VALIDATION_ERROR');
});

test('the shared codes: every non-discrete xx00 code, 1200, 1202, 1255, 1277, 4000, and no other special code', () => {
  for (const code of ['0100', '1200', '1202', '1255', '1277', '2000', '4000', '7300']) assert.equal(isSharedCode(code), true, code);
  for (const code of ['1203', '1234', '1272', '4401', '4477', '5061', '5062', '2345']) assert.equal(isSharedCode(code), false, code);
  // 7400 is xx00 by rule, but reserved: refused by value before anybody asks who holds it.
  assert.equal(new CodeAllocator().validateAssignment('7400', 'fd-1', { controllerEntered: true }).reason, 'VALIDATION_ERROR');
});

test('a held special code that is not shared (1234, 4401, 5061) is refused like a discrete one', () => {
  const alloc = new CodeAllocator();
  for (const code of ['1234', '4401', '5061']) {
    alloc.reassign('fd-1', code, null);
    assert.deepEqual(alloc.validateAssignment(code, 'fd-2', { controllerEntered: true, callsignOf: () => 'COLT1' }),
      { ok: false, reason: 'CODE_IN_USE', detail: 'COLT1' }, code);
  }
  alloc.reassign('fd-1', '1202', null);
  assert.deepEqual(alloc.validateAssignment('1202', 'fd-2', { controllerEntered: true }), { ok: true, warning: 'DUPLICATE_IGNORED_WARNING' });
});

test('NewCode by a Position that holds the SetBlock grant but not the Strip is refused', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFF);
  const strip = create(efsp, c, 'VIPER1');
  const old = codeOf(efsp, strip);
  const ack = act(efsp, c.CD, 'CD', fresh(efsp, strip), { kind: 'NewCode' });
  assert.equal(ack.ok, false);
  assert.equal(ack.reason, 'NOT_OWNER');
  assert.equal(codeOf(efsp, strip), old);
});

test('NewCode on a VFR Strip is refused: a VFR code comes from StartFlightFollowing (or CODE), never NewCode', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFF, { currentTheater: () => 'Test' });
  const tagged = mustAct(efsp, c.AP, 'AP', null, { kind: 'StartFlightFollowing', trackId: '601', flightData: { callsign: 'N601', aircraftData: 'C172' }, code: true });
  const old = codeOf(efsp, tagged);
  const ack = act(efsp, c.AP, 'AP', tagged, { kind: 'NewCode' });
  assert.equal(ack.ok, false);
  assert.equal(ack.reason, 'VALIDATION_ERROR');
  assert.equal(codeOf(efsp, tagged), old);
});
