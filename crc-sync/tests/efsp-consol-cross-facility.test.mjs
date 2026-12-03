// ADR 0132 §5 (ROLES-PLAN-S4 Task S5): a `consolidation` list may name another Facility's Position, and that Position is
// offered the hat (ADR 0110). Taking it is a sign-on at the vacated Position under its own Facility; no Strip moves Board.
// Through handleMessage, against the shipped facility files plus a fixture TESTAPP (TA_LC, TA_AP) whose AP's hat is CTR's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { writeFacility } from './helpers/fixture-facilities.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-consol-cross-facility-'));
for (const [k, v] of Object.entries({
  CRCSYNC_EFSP_FACILITY_DIR: 'facilities',
  CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: 'board.json',
  CRCSYNC_EFSP_MUTATION_LOG_PATH: 'mutations.jsonl',
  CRCSYNC_EFSP_AIRSPACES_PATH: 'airspaces.json',
})) process.env[k] = path.join(tmpDir, v);
fs.writeFileSync(process.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));

writeFacility(process.env.CRCSYNC_EFSP_FACILITY_DIR, {
  facility: 'TESTAPP', displayOrder: 6, positions: ['TA_LC', 'TA_AP'],
  positionClasses: { TA_LC: 'MILITARY_ATC', TA_AP: 'MILITARY_ATC' }, positionRoles: { TA_LC: 'LC', TA_AP: 'AP' }, positionLetters: { TA_LC: 'T', TA_AP: 'A' },
  consolidation: { TA_AP: ['CTR'] }, handBack: {}, arrivalFrom: { TA_AP: ['CTR'] },
  positionRadars: { TA_LC: [], TA_AP: [] }, hiddenBlocks: {},
  bays: {
    TA_LC: [{ bayId: 'ta_lc-bay', rackIds: ['main'] }],
    TA_AP: [{ bayId: 'ta_ap-inbound', rackIds: ['main'], impliesState: 'INBOUND' }, { bayId: 'ta_ap-coordination', rackIds: ['main'], view: 'coordination' }],
  },
  dataOnly: false, aitAuthorized: false,
});

const { createEfsp } = await import('../src/efsp/index.js');
const { freshEfsp, mustAct, hold } = await import('./helpers/efsp-scenario.mjs');

const ARRIVAL_FLIGHT_DATA = { callsign: 'TA1', aircraftType: 'F16', wakeCategory: 'M', originAirport: 'LTAC' };
const entries = (res) => res.broadcasts.flatMap(b => (b.positions && b.positions.updated) || []);
const entryOf = (res, facilityId, positionId) => entries(res).find(p => p.facilityId === facilityId && p.positionId === positionId);
const standing = (efsp, facilityId, positionId) => efsp.snapshotFor(null).positions.find(p => p.facilityId === facilityId && p.positionId === positionId).hatOffers;
const OFFER = { positionId: 'TA_AP', facilityId: 'TESTAPP', count: 1, onRunway: 0, observersFirst: false };

/** CTR and TA_AP staffed; TA_AP makes an ARRIVAL, then signs off: it stays TA_AP's, unstaffed. */
function vacatedWithStrip() {
  const w = freshEfsp(createEfsp, { CTR: 'CENTER', TA_AP: 'TESTAPP' });
  const strip = mustAct(w.efsp, w.c.TA_AP, 'TA_AP', null, { kind: 'CreateStrip', bayId: 'ta_ap-inbound', rackId: 'main', stripType: 'ARRIVAL', flightData: ARRIVAL_FLIGHT_DATA });
  w.left = hold(w.efsp, w.c.TA_AP.session, 'TESTAPP', []);
  return { ...w, strip };
}

test('TA_AP unstaffed with a live Strip, CTR staffed: CTR\'s entry carries the offer, with its Facility', () => {
  const { efsp, left } = vacatedWithStrip();
  assert.deepEqual(left.ack.warnings, [{ positionId: 'TA_AP', count: 1, offeredTo: 'CTR' }]);
  assert.deepEqual(standing(efsp, 'CENTER', 'CTR'), [OFFER], 'the snapshot');
  assert.deepEqual(entryOf(left, 'CENTER', 'CTR').hatOffers, [OFFER], 'the staffing re-send carries CENTER\'s Positions too');
});

test('CTR\'s controller signs on at TA_AP under TESTAPP: ok, the offer is gone, the Strip is still TA_AP\'s on TESTAPP\'s Board', () => {
  const { efsp, c, strip } = vacatedWithStrip();
  const taken = efsp.handleMessage(c.CTR.session, { type: 'efsp-set-positions', facilityId: 'TESTAPP', signedOn: ['TA_AP'] });
  assert.equal(taken.ack.reason, undefined, JSON.stringify(taken.ack));
  assert.deepEqual(taken.ack.signedOn, ['TA_AP']);
  assert.equal(efsp.positionStoreFor('TESTAPP').primaryOf('TA_AP'), 'c-CTR');
  assert.equal(efsp.positionStoreFor('CENTER').primaryOf('CTR'), 'c-CTR', 'still at CTR');
  assert.deepEqual(standing(efsp, 'CENTER', 'CTR'), []);
  assert.deepEqual(entryOf(taken, 'CENTER', 'CTR').hatOffers, [], 'the frame says so');
  const now = efsp.boardStoreFor('TESTAPP').getStrip(strip.stripId);
  assert.equal(now.ownerPositionId, 'TA_AP');
  assert.equal(now.rev, strip.rev, 'untouched');
  assert.equal(efsp.boardStoreFor('CENTER').getAll().length, 0, 'nothing moved to CENTER');
});

test('another controller signs on at TA_AP instead: CTR\'s offer is gone on the next frame, no Strip changes Board', () => {
  const { efsp, strip } = vacatedWithStrip();
  const other = { controllerId: 'c-OTHER', who: 'OTHER' };
  const taken = efsp.handleMessage(other, { type: 'efsp-set-positions', facilityId: 'TESTAPP', signedOn: ['TA_AP'] });
  assert.deepEqual(taken.ack.signedOn, ['TA_AP']);
  assert.deepEqual(entryOf(taken, 'CENTER', 'CTR').hatOffers, []);
  assert.deepEqual(standing(efsp, 'CENTER', 'CTR'), []);
  assert.equal(efsp.boardStoreFor('TESTAPP').getStrip(strip.stripId).ownerPositionId, 'TA_AP');
  assert.equal(efsp.boardStoreFor('CENTER').getAll().length, 0);
});

test('CTR hands an ARRIVAL to unstaffed TA_AP with CTR on offer: delivered at TA_AP with UNSTAFFED_RECEIVER (ADR 0110 §5)', () => {
  const { efsp, c } = freshEfsp(createEfsp, { CTR: 'CENTER' });
  const strip = mustAct(efsp, c.CTR, 'CTR', null, { kind: 'CreateStrip', bayId: 'ctr-enroute', rackId: 'main', stripType: 'ARRIVAL', flightData: ARRIVAL_FLIGHT_DATA });
  const res = efsp.handleMessage(c.CTR.session, {
    version: 1, type: 'efsp-mutation', clientMutationId: 'x-handoff', facilityId: 'CENTER', actingPositionId: 'CTR',
    stripId: strip.stripId, baseRev: strip.rev, op: { kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: 'TESTAPP', toPositionId: 'TA_AP' },
  });
  assert.equal(res.ack.ok, true, JSON.stringify(res.ack));
  assert.deepEqual(res.ack.warnings.map(w => w.code), ['UNSTAFFED_RECEIVER']);
  assert.match(res.ack.warnings[0].detail, /TA_AP is unstaffed: offered to CTR/);
  const replica = efsp.boardStoreFor('TESTAPP').getStrip(res.ack.strip.coordination.peerStripId);
  assert.equal(replica.ownerPositionId, 'TA_AP');
  // ADR 0172 §4: CTR's controller covers TA_AP from another Facility, so this is not ADR 0162's self-handoff (within one
  // Facility): no auto-accept, the proposal waits for the controller who takes TA_AP's hat.
  assert.equal(replica.coordination.state, 'INITIATED', 'cross-Facility cover never auto-accepts');
  assert.equal(res.ack.strip.coordination.state, 'INITIATED');
  assert.deepEqual(standing(efsp, 'CENTER', 'CTR'), [OFFER], 'the replica is a live Strip of TA_AP: CTR is offered its hat');
});

test('an in-Facility offer names its own Facility (INCIRLIK)', () => {
  const { efsp, c } = freshEfsp(createEfsp, { OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK' });
  mustAct(efsp, c.OPS, 'OPS', null, { kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE', flightData: { callsign: 'IN1', aircraftType: 'F16', wakeCategory: 'M', departureAirport: 'LTAG', destinationAirport: 'LTAG' } });
  const s = efsp.boardStoreFor('INCIRLIK').getAll()[0];
  mustAct(efsp, c.OPS, 'OPS', s, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'cd-pending-clearance', rackId: 'main' });
  hold(efsp, c.CD.session, 'INCIRLIK', []);
  assert.deepEqual(standing(efsp, 'INCIRLIK', 'GC'), [{ positionId: 'CD', facilityId: 'INCIRLIK', count: 1, onRunway: 0, observersFirst: false }]);
});
