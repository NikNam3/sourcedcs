// docs/adr/0094: the collaborative overlay survives a crc-sync restart onto the
// same running DCS mission, survives a gRPC reconnect, and does not survive a
// new mission session (the SOT's sim.mission, applied to MissionSession). The
// unit stream is the real GrpcClient against an in-process fake of DCS-gRPC (as
// tests/grpc-client-stream.test.mjs); the wiring is src/collab-wiring.js, the
// same call the feed handlers make.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import crcLog from '../src/log.js';
import { sleep, until } from './helpers/wait.mjs';

const require = createRequire(import.meta.url);
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../dcs-grpc-protos');
const missionPkg = grpc.loadPackageDefinition(protoLoader.loadSync(
  path.join(ROOT, 'dcs/mission/v0/mission.proto'), { keepCase: true, includeDirs: [ROOT] }));
const missionDef = missionPkg.dcs.mission.v0.MissionService.service;


// ── fake DCS-gRPC: whatever `fake.units` holds is streamed on each StreamUnits ──
const fake = { units: [], calls: [] };
const unitMsg = (u) => ({
  time: 1,
  unit: {
    id: u.id, name: u.name, callsign: u.name, coalition: 'COALITION_RED', type: u.type,
    position: { lat: 35, lon: 36, alt: 5000 }, group: { category: 'GROUP_CATEGORY_AIRPLANE' },
  },
});
const server = new grpc.Server();
server.addService(missionDef, {
  StreamUnits(call) {
    fake.calls.push(call);
    call.on('error', () => {});
    for (const u of fake.units) call.write(unitMsg(u));
  },
  StreamEvents(call) { call.on('error', () => {}); },
  GetScenarioCurrentTime(_c, cb) { cb(null, { datetime: '2026-09-30T12:00:00Z' }); },
});
const port = await new Promise((res, rej) =>
  server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (e, p) => e ? rej(e) : res(p)));
after(() => server.forceShutdown());
process.env.DCS_GRPC_HOST = `127.0.0.1:${port}`;
const GrpcClient = require('../src/grpc-client.js');
const TrackStore = require('../src/tracks.js');
const CollaborativeStore = require('../src/collab-store.js');
const { MissionSession } = require('../src/mission-session.js');
const { wireCollabSession } = require('../src/collab-wiring.js');

const VIPER = { id: 101, name: 'Viper 1-1', type: 'F-16C_50' };
const BEAR = { id: 102, name: 'Bear 1-1', type: 'Tu-95MS' };

// One crc-sync process: the same stores and wiring the app builds. The SOT's answers are applied by hand.
function boot(t, dir) {
  const trackStore = new TrackStore();
  const collab = new CollaborativeStore({ persist: true, path: path.join(dir, 'collab.json'), identityOf: (id) => trackStore.get(id) });
  const session = new MissionSession({ path: path.join(dir, 'session.json'), env: {} });
  const grpcClient = new GrpcClient({ backoffBaseMs: 50, backoffCapMs: 50 });
  { const cap = crcLog.capture(); t.after(() => cap.stop()); }
  grpcClient.on('unit', (u) => trackStore.update(u));
  wireCollabSession({ grpcClient, missionSession: session, collabStore: collab });
  const p = {
    trackStore, collab, session, grpcClient,
    // a fresh sim.mission answer naming mission `id`
    announce(id = 'm-1', { reason = 'FIRST', reset = 'NO', old } = {}) {
      const known = { state: 'OK', asOf: 'x', value: { id, seq: 1, reason, theater: 'Syria', fingerprint: 'Syria:1', startedZuluMs: 0, reset } };
      if (old) known.old = true;
      session.apply(known);
    },
    stop() { grpcClient.close(); },
  };
  t.after(() => p.stop());
  grpcClient.connect();
  return p;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'collab-'));
const streamed = (p, ...ids) => until(() => ids.every(id => p.trackStore.get(id)));

test('declare, restart crc-sync against the same running mission: still declared', async (t) => {
  const dir = tmp();
  fake.units = [VIPER, BEAR];
  const a = boot(t, dir);
  await streamed(a, 101, 102);
  a.announce();
  a.collab.declare('101', 'hostile', 'Alice');
  a.collab.rename('102', 'bomber one', 'Bob');
  a.stop();

  const b = boot(t, dir);
  assert.equal(b.collab.get('101'), null, 'held back until the session is confirmed');
  await streamed(b, 101, 102);
  b.announce('m-1', { old: true }); // a last answer kept while the SOT is away settles nothing
  assert.equal(b.collab.get('101'), null, 'an old answer does not open the gate');
  b.announce();
  assert.equal(b.session.currentSeq(), a.session.currentSeq(), 'same mission session');
  assert.equal(b.collab.get('101').iff.state, 'hostile');
  assert.equal(b.collab.get('102').rename.value, 'BOMBER ONE');
});

test('DCS restarted while crc-sync was down (the SOT names a new mission): gone', async (t) => {
  const dir = tmp();
  fake.units = [VIPER];
  const a = boot(t, dir);
  await streamed(a, 101);
  a.announce();
  a.collab.declare('101', 'hostile', 'Alice');
  a.stop();

  // Same .miz, same unit, same id: only the SOT's new mission id reveals the restart.
  const b = boot(t, dir);
  await streamed(b, 101);
  b.announce('m-2', { reason: 'MISSION_START', reset: 'YES' });
  assert.equal(b.session.currentSeq(), a.session.currentSeq() + 1);
  assert.equal(b.collab.get('101'), null);
  await sleep(300);
  assert.equal(b.collab.get('101'), null, 'and never comes back');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'collab.json'), 'utf8')).entries.length, 0);
});

test('DCS restarted and the id re-minted to another unit, no session signal at all: gone', async (t) => {
  const dir = tmp();
  fake.units = [VIPER];
  const a = boot(t, dir);
  await streamed(a, 101);
  a.announce();
  a.collab.declare('101', 'friendly', 'Alice');
  a.stop();

  fake.units = [{ id: 101, name: 'Tanker 9', type: 'KC-135' }]; // id 101, a different unit
  const b = boot(t, dir);
  await streamed(b, 101);
  b.announce();
  await sleep(300);
  assert.equal(b.collab.get('101'), null, 'no stale colour on the re-minted unit');
});

test('a new mission session while up: cleared at once, a reused id does not inherit', async (t) => {
  const dir = tmp();
  fake.units = [VIPER];
  const a = boot(t, dir);
  await streamed(a, 101);
  a.announce();
  a.collab.declare('101', 'hostile', 'Alice');
  a.announce('m-2', { reason: 'MISSION_START', reset: 'PENDING' });
  assert.equal(a.collab.get('101'), null);
  fake.units = [VIPER]; // the very same unit and id in the restarted mission
  await sleep(1200); // a keepalive re-emit
  assert.equal(a.collab.get('101'), null);
});

test('gRPC reconnect while DCS keeps running keeps declarations, even past the 12 s reaper', async (t) => {
  const dir = tmp();
  fake.units = [VIPER];
  fake.calls.length = 0;
  const a = boot(t, dir);
  await streamed(a, 101);
  a.announce();
  a.collab.declare('101', 'hostile', 'Alice');

  fake.calls[0].end(); // the stream drops; the client reconnects
  // The reaper meanwhile: the unit is not being streamed for the moment.
  a.trackStore.remove(101);
  assert.equal(a.collab.evictStale(new Set()), 1);
  assert.equal(a.collab.get('101'), null, 'not shown while its unit is not streamed');
  await until(() => fake.calls.length >= 2);
  await until(() => a.collab.get('101'));
  assert.equal(a.collab.get('101').iff.state, 'hostile');
});

test('crc-sync restart while the gRPC link is down, DCS then returns on the same mission: restored', async (t) => {
  const dir = tmp();
  fake.units = [VIPER];
  const a = boot(t, dir);
  await streamed(a, 101);
  a.announce();
  a.collab.declare('101', 'hostile', 'Alice');
  a.stop();
  fake.units = [];
  const b = boot(t, dir);
  await sleep(100);
  fake.units = [VIPER];
  fake.calls.at(-1).end();
  await streamed(b, 101);
  b.announce();
  await until(() => b.collab.get('101'));
});
