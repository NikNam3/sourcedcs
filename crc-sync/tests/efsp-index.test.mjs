import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { withPaths, STORES } from './helpers/with-paths.mjs';

// The kept EFSP facade (src/efsp/index.js, STATE-MODEL-PLAN-S2 Task 14, P3): the code allocator,
// the position stores and the station frequencies, over the facility directory. The flight world is the flight runtime's
// (tests/flight-runtime-app.test.mjs).
const paths = withPaths('efsp-index-test-', { ...STORES, CRCSYNC_EFSP_FACILITY_DIR: 'facilities' }).apply();

const { createEfsp } = await import('../src/efsp/index.js');
const { loadFacilities } = await import('../src/facility/load.js');
const start = () => createEfsp({ directory: loadFacilities({ env: paths.env }).directory, env: paths.env });

test('createEfsp needs the facility directory: there is no default Facility (ADR 0172 §6)', () => {
  assert.throws(() => createEfsp({ env: paths.env }), /directory is required/);
});

test('createEfsp returns the kept facade', () => {
  const efsp = start();
  assert.ok(efsp.codeAllocator);
  assert.ok(efsp.positionStoreFor('INCIRLIK'));
  assert.equal(efsp.positionStoreFor('NOPE'), null);
  assert.throws(() => efsp.positionStoreFor(undefined), /needs a facilityId/);
  assert.deepEqual(efsp.answerWires.map(w => ['efsp-frequency-mutation', 'efsp-position-ask', 'efsp-plan-file'].filter(t => w.handles(t))), [['efsp-frequency-mutation'], ['efsp-position-ask'], ['efsp-plan-file']]);
  assert.ok(efsp.serviceFrequencies);
  for (const fn of ['handleMessage', 'persist', 'onDisconnect', 'snapshotFor', 'frequencyFrames', 'controllerIdFor']) {
    assert.equal(typeof efsp[fn], 'function', fn);
  }
  assert.equal('boardStoreFor' in efsp, false, 'the Board went (STATE-MODEL-PLAN-S2 Task 15)');
  assert.equal('flightDataStore' in efsp, false);
});

test('controllerIdFor uses the same fallback chain as ws-hub.js\'s session.who', () => {
  const efsp = start();
  assert.equal(efsp.controllerIdFor({ name: 'Alice' }), 'Alice');
  assert.equal(efsp.controllerIdFor({ preferred_username: 'alice.p' }), 'alice.p');
  assert.equal(efsp.controllerIdFor({ sub: 'sub-123' }), 'sub-123');
  assert.equal(efsp.controllerIdFor({}), 'unknown');
});

test('snapshotFor returns a well-formed efsp-snapshot: the Facilities, their directory, Positions, frequencies', () => {
  const snap = start().snapshotFor();
  assert.equal(snap.type, 'efsp-snapshot');
  const shipped = ['INCIRLIK', 'ANKARA', 'NICOSIA', 'ERCAN', 'ATHENS', 'DAMASCUS', 'BEIRUT', 'TELAVIV', 'AMMAN', 'BAGHDAD', 'KONYA', 'FACSFAC', 'CARRIER'];
  assert.deepEqual(snap.facilities, shipped);
  assert.deepEqual(snap.facilityTopology.map(f => f.facilityId), shipped);
  assert.ok(Array.isArray(snap.positions));
  assert.ok(Array.isArray(snap.frequencies));
  for (const gone of ['strips', 'flightDataList', 'bays', 'airspaces', 'storeSeqs']) assert.equal(gone in snap, false, gone);
});

test('onDisconnect releases every Position the controller signed on', () => {
  const efsp = start();
  const session = { controllerId: 'c1', who: 'Alice' };
  efsp.handleMessage(session, { type: 'efsp-set-positions', facilityId: 'INCIRLIK', signedOn: ['GC', 'LC'] });
  assert.equal(efsp.positionStoreFor('INCIRLIK').isStaffed('GC'), true);
  efsp.onDisconnect(session);
  assert.equal(efsp.positionStoreFor('INCIRLIK').isStaffed('GC'), false);
  assert.equal(efsp.positionStoreFor('INCIRLIK').isStaffed('LC'), false);
});

test('a held code persists to state/efsp-stores.json, and a fresh instance restores it', () => {
  const efsp1 = start();
  const code = efsp1.codeAllocator.allocate('f1');
  efsp1.persist();
  assert.ok(fs.existsSync(process.env.CRCSYNC_EFSP_STORES_PATH));
  const efsp2 = start();
  assert.equal(efsp2.codeAllocator.holderOf(code), 'f1');
});
