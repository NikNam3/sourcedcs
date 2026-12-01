import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

/* An SFA Rack with no frequency takes no Strip (docs/adr/0171, docs/wip/DES-SSOT-P05-FREQ.md §5.2): the Rack IS the
 * flight's frequency (sfa.js), so with no SOT record for its service, or no answer at all, CreateStrip, MoveStrip,
 * TransferStrip and an Undo onto it are refused before the Strip changes (Placement#sfaRackRefusal). A Strip already there may be re-ordered on it. A handoff to PAR from an
 * SFA Rack still records the Rack it left when the answer has gone meanwhile. */

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-sfa-nofreq-'));
for (const [k, v] of Object.entries({
  CRCSYNC_EFSP_FACILITY_CONFIG_PATH: 'incirlik.json',
  CRCSYNC_EFSP_FACILITY_CONFIG_PATH_CENTER: 'center.json',
  CRCSYNC_EFSP_FACILITY_CONFIG_PATH_TACTICAL: 'tactical.json',
  CRCSYNC_EFSP_FACILITY_CONFIG_PATH_CARRIER: 'carrier.json',
  CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: 'board.json',
  CRCSYNC_EFSP_MUTATION_LOG_PATH: 'mutations.jsonl',
  CRCSYNC_EFSP_AIRSPACES_PATH: 'airspaces.json',
})) process.env[k] = path.join(tmpDir, v);
fs.writeFileSync(process.env.CRCSYNC_EFSP_AIRSPACES_PATH, '{}');

const { createEfsp } = await import('../src/efsp/index.js');
const { freshEfsp, act, mustAct } = await import('./helpers/efsp-scenario.mjs');
const { SHIPPED } = await import('./helpers/frequency-answer.mjs');

const STAFFED = { OPS: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK', PAR: 'INCIRLIK' };
const board = (efsp) => efsp.boardStoreFor('INCIRLIK');
const strip = (efsp, s) => board(efsp).getStrip(s.stripId);
const freqOf = (efsp, s) => efsp.flightDataStore.getFlightData(s.flightDataId).comms.workingFrequencyMhz;
const toPar = { kind: 'TransferStrip', toPositionId: 'PAR', bayId: 'par-final', rackId: 'main' };
let n = 0;

function inbound(efsp, c) {
  return mustAct(efsp, c.AP, 'AP', null, {
    kind: 'CreateStrip', bayId: 'ap-inbound', rackId: 'main', stripType: 'ARRIVAL',
    flightData: { callsign: `NOF${++n}`, aircraftType: 'F16', wakeCategory: 'M', originAirport: 'LTAG' },
  });
}

function refusedNoFrequency(ack, rackId) {
  assert.equal(ack.ok, false, JSON.stringify(ack));
  assert.equal(ack.reason, 'VALIDATION_ERROR');
  assert.match(ack.detail, new RegExp(`^${rackId} has no frequency`));
}

test('with no answer, a Strip is not moved onto an SFA Rack and stays where it was', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED, { frequencies: null });
  const s = inbound(efsp, c);
  refusedNoFrequency(act(efsp, c.AP, 'AP', s, { kind: 'MoveStrip', bayId: 'ap-sfa', rackId: 'freq-2' }), 'freq-2');
  assert.deepEqual([strip(efsp, s).bayId, strip(efsp, s).rackId, strip(efsp, s).rev], ['ap-inbound', 'main', s.rev]);
});

test('a Rack whose service has no record refuses; one with a record takes the Strip', () => {
  const { 'LTAG/SFA-3': _gone, ...rest } = SHIPPED;
  const { efsp, c } = freshEfsp(createEfsp, STAFFED, { frequencies: rest });
  const s = inbound(efsp, c);
  refusedNoFrequency(act(efsp, c.AP, 'AP', s, { kind: 'MoveStrip', bayId: 'ap-sfa', rackId: 'freq-3' }), 'freq-3');
  const on = mustAct(efsp, c.AP, 'AP', s, { kind: 'MoveStrip', bayId: 'ap-sfa', rackId: 'freq-2' });
  assert.equal(freqOf(efsp, on), 233.1);
});

test('a Strip already on a Rack that lost its frequency may be re-ordered there', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = mustAct(efsp, c.AP, 'AP', inbound(efsp, c), { kind: 'MoveStrip', bayId: 'ap-sfa', rackId: 'freq-2' });
  efsp.serviceFrequencies.noteAnswer(null);
  const again = mustAct(efsp, c.AP, 'AP', strip(efsp, s), { kind: 'MoveStrip', bayId: 'ap-sfa', rackId: 'freq-2' });
  assert.deepEqual([again.bayId, again.rackId], ['ap-sfa', 'freq-2']);
});

test('a missed approach dragged onto an SFA Rack with no frequency is refused; PAR keeps the Strip', () => {
  const { 'LTAG/SFA-3': _gone, ...rest } = SHIPPED;
  const { efsp, c } = freshEfsp(createEfsp, STAFFED, { frequencies: rest });
  const s = mustAct(efsp, c.AP, 'AP', inbound(efsp, c), { kind: 'MoveStrip', bayId: 'ap-sfa', rackId: 'freq-2' });
  mustAct(efsp, c.AP, 'AP', strip(efsp, s), toPar);
  const before = strip(efsp, s);
  refusedNoFrequency(act(efsp, c.PAR, 'PAR', before, { kind: 'TransferStrip', toPositionId: 'AP', bayId: 'ap-sfa', rackId: 'freq-3' }), 'freq-3');
  const after = strip(efsp, s);
  assert.deepEqual([after.ownerPositionId, after.stripType, after.bayId, after.rev], ['PAR', 'FINAL', 'par-final', before.rev]);
});

test('a handoff to PAR from an SFA Rack records the Rack it left even when the answer has gone', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = mustAct(efsp, c.AP, 'AP', inbound(efsp, c), { kind: 'MoveStrip', bayId: 'ap-sfa', rackId: 'freq-2' });
  efsp.serviceFrequencies.noteAnswer(null);
  const handed = mustAct(efsp, c.AP, 'AP', strip(efsp, s), toPar);
  assert.equal(handed.sfaTransfer.frequencyRackId, 'freq-2');
  assert.equal(freqOf(efsp, handed), 233.1, 'the flight keeps the frequency it was given');
});

test('a Strip is not created straight onto an SFA Rack with no frequency', () => {
  const { 'LTAG/SFA-3': _gone, ...rest } = SHIPPED;
  const { efsp, c } = freshEfsp(createEfsp, STAFFED, { frequencies: rest });
  const before = board(efsp).getAll().length;
  const ack = act(efsp, c.AP, 'AP', null, {
    kind: 'CreateStrip', bayId: 'ap-sfa', rackId: 'freq-3', stripType: 'ARRIVAL',
    flightData: { callsign: `NOF${++n}`, aircraftType: 'F16', wakeCategory: 'M', originAirport: 'LTAG' },
  });
  refusedNoFrequency(ack, 'freq-3');
  assert.equal(board(efsp).getAll().length, before, 'nothing was created');
});

test('an Undo that would put a Strip back on an SFA Rack that lost its frequency is refused', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = mustAct(efsp, c.AP, 'AP', inbound(efsp, c), { kind: 'MoveStrip', bayId: 'ap-sfa', rackId: 'freq-2' });
  const moveAck = act(efsp, c.AP, 'AP', strip(efsp, s), { kind: 'MoveStrip', bayId: 'ap-inbound', rackId: 'main' });
  assert.equal(moveAck.ok, true, JSON.stringify(moveAck));
  assert.ok(moveAck.undoable, 'a MoveStrip is undoable');
  efsp.serviceFrequencies.noteAnswer(null);
  refusedNoFrequency(act(efsp, c.AP, 'AP', strip(efsp, s), { kind: 'Undo', actionId: moveAck.undoable.actionId }), 'freq-2');
  assert.deepEqual([strip(efsp, s).bayId, strip(efsp, s).rackId], ['ap-inbound', 'main']);
});
