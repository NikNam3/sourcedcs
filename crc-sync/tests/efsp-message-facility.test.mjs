import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { slot } from './helpers/wire-slots.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

// DES-ROLES §4.4 (docs/wip/ROLES-PLAN-S3.md Task 2): a message's Facility is its acting Position's. A different named
// one is FACILITY_MISMATCH; efsp-set-positions carries no acting Position, so it names its Facility; efsp-resync with
// none is answered with a full snapshot. Against the shipped facility files through handleMessage.

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-message-facility-'));
for (const [k, v] of Object.entries({
  CRCSYNC_EFSP_FACILITY_DIR: 'facilities',
  CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: 'board.json',
  CRCSYNC_EFSP_MUTATION_LOG_PATH: 'mutations.jsonl',
  CRCSYNC_EFSP_AIRSPACES_PATH: 'airspaces.json',
})) process.env[k] = path.join(tmpDir, v);
fs.writeFileSync(process.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));

const { createEfsp } = await import('../src/efsp/index.js');
const { facilityOfMessage } = await import('../src/efsp/wire/message-facility.js');
const { freshEfsp, airborneDeparture, DEPARTURE_FLIGHT_DATA } = await import('./helpers/efsp-scenario.mjs');

const ATC = { OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK', CTR: 'CENTER' };

const world = () => freshEfsp(createEfsp, ATC);

const ctrArrival = (over = {}) => ({
  version: 1, type: 'efsp-mutation', clientMutationId: crypto.randomUUID(), actingPositionId: 'CTR',
  op: { kind: 'CreateStrip', bayId: 'ctr-enroute', rackId: 'main', stripType: 'ARRIVAL', flightData: { callsign: 'W5', aircraftType: 'F16', wakeCategory: 'M', originAirport: 'LTAC' } },
  ...over,
});

test('facilityOfMessage: the acting Position\'s Facility; a different one is FACILITY_MISMATCH; an unknown Position is VALIDATION_ERROR', () => {
  const { efsp } = world();
  const ctx = { facilityConfig: efsp.facilityConfig };
  assert.deepEqual(facilityOfMessage(ctx, { actingPositionId: 'CTR' }), { facilityId: 'CENTER' });
  assert.deepEqual(facilityOfMessage(ctx, { actingPositionId: 'CTR', facilityId: 'CENTER' }), { facilityId: 'CENTER' });
  const mismatch = facilityOfMessage(ctx, { actingPositionId: 'CTR', facilityId: 'INCIRLIK' });
  assert.equal(mismatch.refusal.reason, 'FACILITY_MISMATCH');
  assert.equal(mismatch.refusal.detail, 'CTR is a Position of CENTER, not INCIRLIK');
  const unknown = facilityOfMessage(ctx, { actingPositionId: 'NOPE' });
  assert.equal(unknown.refusal.reason, 'VALIDATION_ERROR');
  assert.match(unknown.refusal.detail, /unknown Position NOPE/);
});

test('a mutation from CTR naming no Facility lands on CENTER\'s Board, never INCIRLIK\'s (Review Focus 2)', () => {
  const { efsp, c } = world();
  const out = efsp.handleMessage(c.CTR.session, ctrArrival());
  assert.equal(out.ack.ok, true, JSON.stringify(out.ack));
  assert.equal(out.ack.facilityId, 'CENTER');
  assert.equal(efsp.boardStoreFor('CENTER').getAll().length, 1);
  assert.equal(efsp.boardStoreFor('INCIRLIK').getAll().length, 0);
});

test('a mutation from CTR naming INCIRLIK is FACILITY_MISMATCH, unaudited, and changes nothing', () => {
  const { efsp, c } = world();
  const out = efsp.handleMessage(c.CTR.session, ctrArrival({ facilityId: 'INCIRLIK' }));
  assert.equal(out.ack.type, 'efsp-mutation-ack');
  assert.equal(out.ack.ok, false);
  assert.equal(out.ack.reason, 'FACILITY_MISMATCH');
  assert.equal(out.unaudited, true);
  assert.equal(efsp.boardStoreFor('CENTER').getAll().length, 0);
  assert.equal(efsp.boardStoreFor('INCIRLIK').getAll().length, 0);
});

test('a mutation whose acting Position is of no Facility is VALIDATION_ERROR, unaudited, no throw (Review Focus 3)', () => {
  const { efsp, c } = world();
  const out = efsp.handleMessage(c.CTR.session, ctrArrival({ actingPositionId: 'NOPE' }));
  assert.equal(out.ack.ok, false);
  assert.equal(out.ack.reason, 'VALIDATION_ERROR');
  assert.match(out.ack.detail, /unknown Position NOPE/);
  assert.equal(out.unaudited, true);
});

test('a runway-status op from LC naming CENTER is FACILITY_MISMATCH', () => {
  const { efsp, c } = world();
  const out = efsp.handleMessage(c.LC.session, {
    version: 1, type: 'efsp-runway-status-mutation', clientMutationId: crypto.randomUUID(),
    facilityId: 'CENTER', actingPositionId: 'LC', op: { kind: 'CloseRunway', runwayId: '05/23' },
  });
  assert.equal(out.ack.type, 'efsp-runway-status-ack');
  assert.equal(out.ack.ok, false);
  assert.equal(out.ack.reason, 'FACILITY_MISMATCH');
  assert.equal(out.unaudited, true);
});

test('efsp-set-positions naming no Facility is refused, nothing signed on', () => {
  const { efsp } = freshEfsp(createEfsp, {});
  const session = { controllerId: 'c-x', who: 'X' };
  const out = efsp.handleMessage(session, { type: 'efsp-set-positions', signedOn: ['GC'] });
  assert.equal(out.ack.type, 'efsp-positions-ack');
  assert.equal(out.ack.reason, 'VALIDATION_ERROR');
  assert.match(out.ack.detail, /names its Facility/);
  assert.deepEqual(out.ack.signedOn, []);
  assert.equal(efsp.positionStoreFor('INCIRLIK').isStaffed('GC'), false);
});

test('efsp-set-positions with a Position of another Facility is FACILITY_MISMATCH, and the refusal is whole', () => {
  const { efsp } = freshEfsp(createEfsp, {});
  const session = { controllerId: 'c-x', who: 'X' };
  const out = efsp.handleMessage(session, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['GC', 'CTR'] });
  assert.equal(out.ack.reason, 'FACILITY_MISMATCH');
  assert.match(out.ack.detail, /CTR/);
  assert.deepEqual(out.ack.signedOn, []);
  assert.equal(efsp.positionStoreFor('INCIRLIK').isStaffed('GC'), false);
  assert.equal(efsp.positionStoreFor('CENTER').isStaffed('CTR'), false);
});

test('efsp-set-positions still drops an id of no Facility (a deleted range), signing on the rest (Review Focus 1)', () => {
  const { efsp } = freshEfsp(createEfsp, {});
  const session = { controllerId: 'c-x', who: 'X' };
  const out = efsp.handleMessage(session, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['GC', 'RANGE_GONE'] });
  assert.equal(out.ack.reason, undefined, JSON.stringify(out.ack));
  assert.deepEqual(out.ack.signedOn, ['GC']);
  assert.equal(efsp.positionStoreFor('INCIRLIK').isStaffed('GC'), true);
});

test('efsp-resync naming no Facility is answered with a full snapshot, never a Board delta', () => {
  const { efsp, c } = world();
  const out = efsp.handleMessage(c.OPS.session, { type: 'efsp-resync', lastBoardSeq: 0, boardEpoch: efsp.boardStoreFor('INCIRLIK').epoch });
  assert.equal(out.ack.type, 'efsp-resync-reply');
  assert.equal(out.ack.answer, 'snapshot');
});

test('a MARSA declare from CTR sends its flight data on CENTER\'s Board delta, at that Board\'s seq (Review Focus 4)', () => {
  const { efsp, c } = world();
  const tanker = airborneDeparture(efsp, c, { ...DEPARTURE_FLIGHT_DATA, callsign: 'SHELL71' });
  const rx = airborneDeparture(efsp, c, { ...DEPARTURE_FLIGHT_DATA, callsign: 'VIPER11' });
  const out = efsp.handleMessage(c.CTR.session, {
    version: 1, type: 'efsp-marsa-mutation', clientMutationId: crypto.randomUUID(), actingPositionId: 'CTR',
    op: { kind: 'DeclareMarsa', participants: [tanker.flightDataId, rx.flightDataId], startEvent: 'TANKER_ACCEPTED', endCondition: 'VERTICALLY_POSITIONED', declaringCallsign: 'SHELL71' },
  });
  assert.equal(out.ack.ok, true, JSON.stringify(out.ack));
  const primary = slot(out, 'primary');
  assert.equal(primary.type, 'efsp-board-delta');
  assert.equal(primary.facilityId, 'CENTER');
  assert.equal(primary.boardSeq, efsp.boardStoreFor('CENTER').currentSeq);
  assert.ok(primary.flightDataList.updated.length >= 2);
});

