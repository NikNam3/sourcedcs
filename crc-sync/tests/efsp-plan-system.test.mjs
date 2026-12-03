import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withPaths } from './helpers/with-paths.mjs';

// state-paths.js reads CRCSYNC_STATE_DIR at module load: a temp dir before any import.
withPaths('efsp-plan-system-test-', {}, { stateDir: true }).apply();

// DES-V26 §3.3 (V26-PLAN-1 Task 4): the Board's system methods a posted flight plan goes through. Posting is a server
// actor, never a controller: audited as `system`, no acting Position, no replay cache, no undo.
const { createEfsp } = await import('../src/efsp/index.js');
const { checkPersistedShape } = await import('../src/efsp/stores.js');
const { toPostedSeed } = await import('../src/efsp/flight-plan-lookup.js');
const { createFacilityConfig } = await import('../src/efsp/facility-config.js');

const FAC = 'INCIRLIK';
const WALL = { t: 1_800_000_000_000, now() { return this.t; } };
const PLAN = {
  id: 'p-1', aircraftId: 'VIPER11', numAircraft: '2', aircraftType: 'F-16C', wtc: 'M', depAerodrome: 'LTAG', destAerodrome: 'LTAC',
  route: 'DCT', levelValue: 'F250', otherInfo: 'RMK/X', depTime: '1230', flightRules: 'I',
};
const MISSION_DEP = Date.UTC(2026, 11, 3, 12, 30);
const PLAN_REF = { planId: 'p-1', aircraftId: 'VIPER11', realDepUtc: Date.UTC(2026, 11, 3, 12, 30) };

// Each test its own Board snapshot and Mutation log, so no test restores another's Strips.
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-plan-system-'));
  const env = { ...process.env, CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: path.join(dir, 'efsp-board.json'), CRCSYNC_EFSP_MUTATION_LOG_PATH: path.join(dir, 'efsp-mutations.jsonl') };
  const efsp = createEfsp({ env, wallClock: WALL });
  const board = efsp.boardStoreFor(FAC);
  return { efsp, board };
}

function as(efsp, positionId) {
  const session = { controllerId: `c-${positionId}`, who: positionId };
  efsp.handleMessage(session, { type: 'efsp-set-positions', facilityId: FAC, signedOn: [positionId] });
  return (strip, op) => efsp.handleMessage(session, {
    version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(), facilityId: FAC, actingPositionId: positionId,
    stripId: strip ? strip.stripId : undefined, baseRev: strip ? strip.rev : undefined, op,
  }).ack;
}

function post(board, over = {}) {
  return board.postPlan({ positionId: 'OPS', bayId: 'ops-proposed', rackId: 'main', initialState: 'PROPOSED', seed: toPostedSeed(PLAN, MISSION_DEP), planRef: PLAN_REF, ...over });
}

const systemEntries = (efsp, reason, stripId) => efsp.mutationLog.readAll().filter(e => e.reason === reason && e.stripId === stripId);

test('toPostedSeed: the filed seed plus callsign, size and the mission-time departure', () => {
  const seed = toPostedSeed(PLAN, MISSION_DEP);
  assert.equal(seed.callsign, 'VIPER11');
  assert.equal(seed.flightSize, 2);
  assert.equal(seed.flightPlanDepartureUtc, MISSION_DEP);
  assert.equal(seed.route, 'DCT');
  assert.equal(seed.aircraftType, 'F16');
  assert.equal(toPostedSeed({ ...PLAN, numAircraft: 'x' }, MISSION_DEP).flightSize, undefined);
});

test('postPlan creates a DEPARTURE with the callsign, a code, planRef.stripId and a system PLAN_POSTED entry', () => {
  const { efsp, board } = setup();
  const out = post(board);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.touched.length, 1);
  assert.equal(out.flightData.length, 1);
  const [strip] = out.touched;
  const [fd] = out.flightData;
  assert.equal(strip.stripType, 'DEPARTURE');
  assert.equal(strip.state, 'PROPOSED');
  assert.equal(strip.ownerPositionId, 'OPS');
  assert.equal(strip.planNote, null);
  assert.equal(fd.identity.callsign, 'VIPER11');
  assert.equal(fd.identity.flightSize, 2);
  assert.match(fd.identity.beaconAssigned, /^[0-7]{4}$/);
  assert.equal(fd.timeInputs.flightPlanDepartureUtc, MISSION_DEP);
  assert.deepEqual(fd.planRef, { ...PLAN_REF, stripId: strip.stripId, pinned: false, lastEditWall: null, rerouted: false, noted: null, acked: null });
  const [entry] = systemEntries(efsp, 'PLAN_POSTED', strip.stripId);
  assert.ok(entry, 'a PLAN_POSTED entry');
  assert.equal(entry.actorId, 'system');
  assert.equal(entry.actingPositionId, null);
  assert.equal(entry.before, null);
  assert.equal(entry.after.stripId, strip.stripId);
  assert.equal(entry.stripId, strip.stripId);
});

test('postPlan runs CreateStrip checks (an unknown Bay is refused, nothing minted) and never throws on a refusal', () => {
  const { efsp, board } = setup();
  const before = efsp.flightDataStore.getAll().length;
  const out = post(board, { bayId: 'no-such-bay' });
  assert.equal(out.ok, false);
  assert.ok(out.reason);
  assert.deepEqual(out.touched, []);
  assert.deepEqual(out.flightData, []);
  assert.equal(efsp.flightDataStore.getAll().length, before);
});

test('postPlan with the code pool exhausted is a refusal, not a throw', () => {
  const { efsp, board } = setup();
  efsp.flightDataStore.codeAllocator.allocate = () => null;
  const out = post(board);
  assert.equal(out.ok, false);
  assert.equal(out.reason, 'VALIDATION_ERROR');
  assert.equal(board.getAll().length, 0);
});

test('a client CreateStrip with planRef and flightPlanDepartureUtc in its seed gets a Strip without them', () => {
  const { efsp } = setup();
  const ops = as(efsp, 'OPS');
  const ack = ops(null, { kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE',
    flightData: { callsign: 'VIPER12', route: 'DCT', planRef: { ...PLAN_REF, stripId: 'x', pinned: false }, flightPlanDepartureUtc: 12345 } });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  const fd = efsp.flightDataStore.getFlightData(ack.strip.flightDataId);
  assert.equal(fd.planRef, undefined);
  assert.equal(fd.timeInputs.flightPlanDepartureUtc, null);
  assert.equal('planNote' in ack.strip, false);
});

test('amendPlan writes only the given paths, audited PLAN_AMENDED, and stores the new planRef', () => {
  const { efsp, board } = setup();
  const [strip] = post(board).touched;
  const fd0 = JSON.parse(JSON.stringify(efsp.flightDataStore.getFlightData(strip.flightDataId)));
  const out = board.amendPlan(strip.stripId, { 'filed.route': 'DCT KAYSE DCT' }, { ...PLAN_REF, realDepUtc: PLAN_REF.realDepUtc + 60_000 });
  assert.equal(out.ok, true, JSON.stringify(out));
  const fd = out.flightData[0];
  assert.equal(fd.filed.route, 'DCT KAYSE DCT');
  assert.equal(fd.filed.requestedAltitude, fd0.filed.requestedAltitude);
  assert.equal(fd.filed.remarks, fd0.filed.remarks);
  assert.deepEqual(fd.identity, fd0.identity);
  assert.equal(fd.provenance['filed.route'], 'COMPUTER_GENERATED', 'a plan amendment is not a controller entry');
  assert.equal(fd.planRef.realDepUtc, PLAN_REF.realDepUtc + 60_000);
  assert.equal(fd.planRef.stripId, strip.stripId);
  board.amendPlan(strip.stripId, {}, { realDepUtc: PLAN_REF.realDepUtc });
  assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).planRef.planId, 'p-1', 'a key the new planRef leaves out is kept');
  const [entry] = systemEntries(efsp, 'PLAN_AMENDED', strip.stripId);
  assert.equal(entry.actorId, 'system');
  assert.equal(entry.actingPositionId, null);
  assert.deepEqual(entry.before, { 'filed.route': 'DCT' }, 'the flight data values written, not Strip clones');
  assert.deepEqual(entry.after, { 'filed.route': 'DCT KAYSE DCT' });
  assert.deepEqual(entry.paths, ['filed.route']);
});

test('amendPlan refuses a path that is not writable before writing any', () => {
  const { efsp, board } = setup();
  const [strip] = post(board).touched;
  const out = board.amendPlan(strip.stripId, { 'filed.route': 'X', 'identity.beaconAssigned': '1234' }, PLAN_REF);
  assert.equal(out.ok, false);
  assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).filed.route, 'DCT');
});

test('a controller SetBlock on route sets planRef.pinned (with lastEditWall) and clears planNote', () => {
  const { efsp, board } = setup();
  const [strip] = post(board).touched;
  board.setPlanNote(strip.stripId, 'CHANGED');
  assert.equal(board.getStrip(strip.stripId).planNote, 'CHANGED');
  WALL.t += 5_000;
  const ops = as(efsp, 'OPS');
  const ack = ops(board.getStrip(strip.stripId), { kind: 'SetBlock', blockId: '9', value: 'DCT OTHER' });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(board.getStrip(strip.stripId).planNote, null);
  const fd = efsp.flightDataStore.getFlightData(strip.flightDataId);
  assert.equal(fd.planRef.pinned, true);
  assert.equal(fd.planRef.lastEditWall, WALL.t);
  // pinned: no field overwrite, no reshift
  const amended = board.amendPlan(strip.stripId, { 'filed.route': 'PLAN AGAIN' }, PLAN_REF);
  assert.equal(amended.ok, true);
  assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).filed.route, 'DCT OTHER');
  const shifted = board.reshiftPlan(strip.stripId, MISSION_DEP + 600_000);
  assert.deepEqual(shifted.touched, []);
  assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).timeInputs.flightPlanDepartureUtc, MISSION_DEP);
});

test('setPlanNote keeps the plan version it was raised for (planRef.noted); the controller\'s Block edit acknowledges it (planRef.acked)', () => {
  const { efsp, board } = setup();
  const [strip] = post(board).touched;
  const v1 = { realDepUtc: PLAN_REF.realDepUtc, aircraftId: 'VIPER11', amendedAt: '2026-12-03T11:00:00.000Z', gone: false };
  const v2 = { ...v1, amendedAt: '2026-12-03T11:05:00.000Z' };
  board.setPlanNote(strip.stripId, 'CHANGED', v1);
  const fdOf = () => efsp.flightDataStore.getFlightData(strip.flightDataId);
  assert.deepEqual(fdOf().planRef.noted, v1);
  // The same note for a newer version: the version moves, the Strip's note and rev stay, no second PlanNote entry.
  const rev = board.getStrip(strip.stripId).rev;
  const again = board.setPlanNote(strip.stripId, 'CHANGED', v2);
  assert.equal(again.ok, true);
  assert.deepEqual(again.flightData.map((f) => f.flightDataId), [strip.flightDataId]);
  assert.deepEqual(fdOf().planRef.noted, v2);
  assert.equal(board.getStrip(strip.stripId).rev, rev);
  assert.equal(efsp.mutationLog.readAll().filter((e) => e.op === 'PlanNote' && e.stripId === strip.stripId).length, 1);
  assert.deepEqual(board.setPlanNote(strip.stripId, 'CHANGED', v2).touched, []);
  const ops = as(efsp, 'OPS');
  const ack = ops(board.getStrip(strip.stripId), { kind: 'SetBlock', blockId: '9', value: 'DCT OTHER' });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(board.getStrip(strip.stripId).planNote, null);
  assert.deepEqual(fdOf().planRef.acked, v2);
  assert.equal(fdOf().planRef.noted, null);
});

test('a SetBlock that is not filed data (an annotation) does not pin', () => {
  const { efsp, board } = setup();
  const [strip] = post(board).touched;
  const ops = as(efsp, 'OPS');
  const ack = ops(board.getStrip(strip.stripId), { kind: 'SetBlock', blockId: '9A', value: 'X' });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).planRef.pinned, false);
});

test('setPlanNote audits and refuses an unknown note', () => {
  const { efsp, board } = setup();
  const [strip] = post(board).touched;
  assert.equal(board.setPlanNote(strip.stripId, 'NONSENSE').ok, false);
  const out = board.setPlanNote(strip.stripId, 'CANCELLED');
  assert.equal(out.ok, true);
  assert.equal(out.touched[0].planNote, 'CANCELLED');
  const entry = efsp.mutationLog.readAll().find(e => e.op === 'PlanNote' && e.stripId === strip.stripId);
  assert.equal(entry.actorId, 'system');
  assert.equal(entry.before.planNote, null);
  assert.equal(entry.after.planNote, 'CANCELLED');
});

test('reshiftPlan moves the plan departure, one PLAN_RESHIFT entry, the Strip rev unchanged', () => {
  const { efsp, board } = setup();
  const [strip] = post(board).touched;
  const rev = board.getStrip(strip.stripId).rev;
  const out = board.reshiftPlan(strip.stripId, MISSION_DEP + 600_000);
  assert.equal(out.ok, true);
  assert.equal(out.flightData[0].timeInputs.flightPlanDepartureUtc, MISSION_DEP + 600_000);
  assert.equal(board.getStrip(strip.stripId).rev, rev);
  assert.equal(systemEntries(efsp, 'PLAN_RESHIFT', strip.stripId).length, 1);
  assert.deepEqual(board.reshiftPlan(strip.stripId, MISSION_DEP + 600_000).touched, [], 'unchanged: nothing written');
  assert.equal(systemEntries(efsp, 'PLAN_RESHIFT', strip.stripId).length, 1);
});

test('retireForPlan DROPs the Strip with before/after and releases the code', () => {
  const { efsp, board } = setup();
  const [strip] = post(board).touched;
  const code = efsp.flightDataStore.getFlightData(strip.flightDataId).identity.beaconAssigned;
  const out = board.retireForPlan(strip.stripId, 'PLAN_CANCELLED');
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.touched[0].state, 'DROPPED');
  const [entry] = systemEntries(efsp, 'PLAN_CANCELLED', strip.stripId);
  assert.equal(entry.actorId, 'system');
  assert.equal(entry.actingPositionId, null);
  assert.equal(entry.before.state, 'PROPOSED');
  assert.equal(entry.after.state, 'DROPPED');
  assert.equal(efsp.flightDataStore.codeAllocator.holderOf(code), null);
});

test('retireForPlan PLAN_REROUTED drops the Strip, stamps planRef.rerouted and is audited PLAN_REROUTED', () => {
  const { efsp, board } = setup();
  const [strip] = post(board).touched;
  const out = board.retireForPlan(strip.stripId, 'PLAN_REROUTED');
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.touched[0].state, 'DROPPED');
  assert.equal(out.flightData[0].planRef.rerouted, true);
  assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).planRef.rerouted, true);
  const [entry] = systemEntries(efsp, 'PLAN_REROUTED', strip.stripId);
  assert.equal(entry.actorId, 'system');
  assert.equal(entry.after.state, 'DROPPED');
  assert.equal(systemEntries(efsp, 'PLAN_CANCELLED', strip.stripId).length, 0, 'a re-route is not a cancellation');
});

test('retireForPlan PLAN_CANCELLED and PLAN_PURGED leave planRef.rerouted false', () => {
  for (const reason of ['PLAN_CANCELLED', 'PLAN_PURGED']) {
    const { efsp, board } = setup();
    const [strip] = post(board).touched;
    assert.equal(board.retireForPlan(strip.stripId, reason).ok, true);
    assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).planRef.rerouted, false, reason);
  }
});

test('retireForPlan refuses an unknown reason, a hand-made Strip and a Strip past PENDING_CLEARANCE', () => {
  const { efsp, board } = setup();
  const [strip] = post(board).touched;
  assert.equal(board.retireForPlan(strip.stripId, 'WHATEVER').ok, false);
  const ops = as(efsp, 'OPS');
  const hand = ops(null, { kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE', flightData: { callsign: 'VIPER13' } });
  assert.equal(board.retireForPlan(hand.strip.stripId, 'PLAN_PURGED').ok, false);
  board.getStrip(strip.stripId).state = 'CLEARED';
  assert.equal(board.retireForPlan(strip.stripId, 'PLAN_PURGED').ok, false);
  assert.equal(board.amendPlan(strip.stripId, { 'filed.route': 'X' }, PLAN_REF).ok, false);
});

test('snapshots with and without planRef/planNote pass checkPersistedShape', () => {
  const { efsp, board } = setup();
  const body = () => JSON.parse(JSON.stringify({ persistedWallAt: 0, boards: { [FAC]: board.snapshot() }, flightData: efsp.flightDataStore.snapshot() }));
  assert.doesNotThrow(() => checkPersistedShape(body(), 'x'));
  const [strip] = post(board).touched;
  board.setPlanNote(strip.stripId, 'CHANGED');
  const withKeys = body();
  assert.ok(withKeys.boards[FAC].strips.some(s => s.planNote === 'CHANGED'));
  assert.ok(withKeys.flightData.flightDataList.some(f => f.planRef && f.planRef.stripId === strip.stripId));
  assert.doesNotThrow(() => checkPersistedShape(withKeys, 'x'));
  board.retireForPlan(strip.stripId, 'PLAN_REROUTED');
  const rerouted = body();
  assert.ok(rerouted.flightData.flightDataList.some(f => f.planRef && f.planRef.rerouted === true));
  assert.doesNotThrow(() => checkPersistedShape(rerouted, 'x'));
  const v = { realDepUtc: 1, aircraftId: 'VIPER11', amendedAt: null, gone: false };
  efsp.flightDataStore.setPlanRef(strip.flightDataId, { noted: v, acked: { ...v, gone: true } });
  const versioned = body();
  assert.ok(versioned.flightData.flightDataList.some(f => f.planRef && f.planRef.acked && f.planRef.acked.gone === true));
  assert.doesNotThrow(() => checkPersistedShape(versioned, 'x'));
  versioned.flightData.flightDataList.find(f => f.planRef && f.planRef.acked).planRef.acked.junk = 1;
  assert.throws(() => checkPersistedShape(versioned, 'x'), /planRef\.acked\.junk/);
  withKeys.flightData.flightDataList.find(f => f.planRef && f.planRef.stripId === strip.stripId).planRef.junk = 1;
  assert.throws(() => checkPersistedShape(withKeys, 'x'), /planRef\.junk/);
});

test('postPlan refuses a Position that is not of this Board\'s Facility, minting nothing', () => {
  const { efsp, board } = setup();
  const before = efsp.flightDataStore.getAll().length;
  const config = createFacilityConfig({ env: process.env });
  const otherFacility = config.getFacilityIds().find(f => f !== FAC && config.getPositionSet(f).length);
  const otherPosition = config.getPositionSet(otherFacility)[0];
  assert.ok(otherPosition, 'another Facility has a Position');
  for (const positionId of ['NOBODY', null, otherPosition]) {
    const out = post(board, { positionId });
    assert.equal(out.ok, false, String(positionId));
    assert.equal(out.reason, 'VALIDATION_ERROR');
  }
  assert.equal(efsp.flightDataStore.getAll().length, before);
});

test('reshiftPlan does nothing once the aircraft took off: takeoff stamped, or DEPARTED or later', () => {
  const { efsp, board } = setup();
  const [a] = post(board).touched;
  efsp.flightDataStore.setTakeoffStamp(a.flightDataId, MISSION_DEP + 60_000);
  assert.deepEqual(board.reshiftPlan(a.stripId, MISSION_DEP + 600_000).touched, []);
  assert.equal(efsp.flightDataStore.getFlightData(a.flightDataId).timeInputs.flightPlanDepartureUtc, MISSION_DEP);
  const [b] = post(board, { seed: { ...toPostedSeed(PLAN, MISSION_DEP), callsign: 'VIPER21' }, planRef: { ...PLAN_REF, planId: 'p-2' } }).touched;
  for (const state of ['DEPARTED', 'HANDED_OFF']) {
    board.getStrip(b.stripId).state = state;
    assert.deepEqual(board.reshiftPlan(b.stripId, MISSION_DEP + 600_000).touched, [], state);
  }
  board.getStrip(b.stripId).state = 'LUAW';
  assert.equal(board.reshiftPlan(b.stripId, MISSION_DEP + 600_000).touched.length, 1, 'LUAW is still on the ground');
  assert.equal(systemEntries(efsp, 'PLAN_RESHIFT', a.stripId).length, 0);
});

test('setPlanNote(null) clears the note', () => {
  const { board } = setup();
  const [strip] = post(board).touched;
  board.setPlanNote(strip.stripId, 'CHANGED');
  const out = board.setPlanNote(strip.stripId, null);
  assert.equal(out.ok, true);
  assert.equal(out.touched.length, 1);
  assert.equal(board.getStrip(strip.stripId).planNote, null);
});

test('reshiftPlan and setPlanNote refuse a hand-made Strip', () => {
  const { efsp, board } = setup();
  const hand = as(efsp, 'OPS')(null, { kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE', flightData: { callsign: 'VIPER14' } });
  assert.equal(hand.ok, true);
  for (const out of [board.reshiftPlan(hand.strip.stripId, MISSION_DEP), board.setPlanNote(hand.strip.stripId, 'CHANGED')]) {
    assert.equal(out.ok, false);
    assert.equal(out.reason, 'VALIDATION_ERROR');
    assert.deepEqual(out.touched, []);
  }
  assert.equal('planNote' in board.getStrip(hand.strip.stripId), false);
});
