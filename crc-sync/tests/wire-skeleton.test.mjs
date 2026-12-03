import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import WsHub from '../src/ws-hub.js';
import TrackStore from '../src/tracks.js';
import CollaborativeStore from '../src/collab-store.js';
import { airspaceFile } from './helpers/airspace-file.mjs';

const require = createRequire(import.meta.url);
const families = require('../src/efsp/wire/families');
const { ReplayCache } = require('../src/efsp/sync/replay-cache.js');

test('the replay cache accepts exactly the kinds the registry declares', () => {
  assert.deepEqual([...families.REPLAY_KINDS].sort(), ['airspace', 'carrier', 'correlation', 'frequency', 'marsa', 'release', 'runwayStatus']);
  const cache = new ReplayCache();
  for (const kind of families.REPLAY_KINDS) cache.set(kind, 'c1', { ok: true });
  assert.throws(() => cache.set('nope', 'c1', { ok: true }), /unknown kind/);
});

test('the registry is in snapshot key order and every family has a unique request type', () => {
  assert.deepEqual(families.FAMILIES.filter(f => f.snapshotKey).map(f => f.snapshotKey), ['airspaces', 'correlations', 'marsa', 'runwayStatuses', 'carriers', 'releases', 'frequencies']);
  assert.equal(new Set(families.FAMILIES.map(f => f.type)).size, families.FAMILIES.length);
});

test('WsHub.stop() clears the tick attach() started, and is safe twice', () => {
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore() });
  const server = http.createServer();
  hub.attach(server);
  assert.ok(hub._timer, 'attach() started the tick');
  hub.stop();
  assert.equal(hub._timer, null);
  hub.stop();
  hub._wss.close();
});

// Finding F1 (docs/wip/WIRE.md), fixed: a gate refusal made before the store is marked `unaudited`, in every one of the seven
// mutation families, so the metrics tap writes it to the Mutation log (docs/adr/0083). The log entry carries what the
// refusal concerned (the family's subject key).
test('each of the seven mutation families\' gate refusal is logged once, with its subject', async () => {
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const crcLog = (await import('../src/log.js')).default;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wire-skeleton-f1-'));
  for (const [k, v] of Object.entries({
    CRCSYNC_EFSP_FACILITY_DIR: 'facilities',
    CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: 'board.json',
    CRCSYNC_EFSP_MUTATION_LOG_PATH: 'mutations.jsonl', CRCSYNC_EFSP_AIRSPACES_PATH: 'airspaces.json',
    CRCSYNC_EFSP_TRAFFIC_COUNT_PATH: 'traffic-count.jsonl', CRCSYNC_EFSP_METRICS_PATH: 'metrics.json',
    CRCSYNC_EFSP_INSTRUMENTATION_CONFIG_PATH: 'instrumentation.json',
  })) process.env[k] = path.join(tmpDir, v);
  fs.writeFileSync(process.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
  const { createEfsp } = await import('../src/efsp/index.js');
  const facilityConfig = (await import('../src/efsp/facility-config.js')).createFacilityConfig();
  const { createEfspInstrumentation } = await import('../src/efsp/metrics.js');
  const efsp = createEfsp();
  const cap = crcLog.capture();
  try { createEfspInstrumentation({ efsp, facilityConfig, correlationStats: () => ({ rate: null, eligible: 0 }), obligationStats: () => ({}) }); } finally { cap.stop(); }

  const session = { controllerId: 'nobody' }; // holds no Position, so every gate refuses it
  const cases = [
    ['efsp-airspace-mutation', { airspaceId: 'A1', op: { kind: 'SetControlling' } }, 'airspaceId', 'A1'],
    ['efsp-correlation-mutation', { flightDataId: 'fd1', op: { kind: 'Bind' } }, 'flightDataId', 'fd1'],
    ['efsp-marsa-mutation', { marsaId: 'm1', op: { kind: 'Create' } }, 'marsaId', 'm1'],
    ['efsp-runway-status-mutation', { op: { kind: 'Suspend', runwayId: '05' } }, 'facilityId', 'INCIRLIK'],
    ['efsp-carrier-mutation', { hullId: 'CVN-1', op: { kind: 'SetRecoveryCase' } }, 'hullId', 'CVN-1'],
    ['efsp-frequency-mutation', { op: { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 276 } }, 'facilityId', 'INCIRLIK'], // docs/adr/0131, 0171
    ['efsp-release-mutation', { op: { kind: 'RequestRelease', flightDataId: 'fd9' } }, 'flightDataId', 'fd9'], // docs/adr/0174
  ];
  assert.equal(cases.length, families.FAMILIES.filter(f => f.replayKind).length, 'every mutation family is covered');
  for (const [type, extra, key, value] of cases) {
    const cmid = `f1-${type}`;
    const { ack } = efsp.handleMessage(session, { version: 1, type, clientMutationId: cmid, facilityId: 'INCIRLIK', actingPositionId: 'LC', ...extra });
    assert.equal(ack.ok, false, type);
    const entries = efsp.mutationLog.readAll().filter(e => e.clientMutationId === cmid);
    assert.equal(entries.length, 1, `${type}: one Mutation-log entry for its gate refusal`);
    assert.equal(entries[0].ok, false);
    assert.equal(entries[0][key], value, `${type}: the entry says what it concerned`);
  }
});

// An asynchronous family (docs/wip/DES-SSOT-P05-FREQ.md §5.3): `applyAsync` instead of `apply`. The round trip answers at
// once with no ack and no broadcast, and `later` settles with them; the replay cache is written when it settles, and a
// replay of a pending clientMutationId waits for the same outcome.
const skeleton = require('../src/efsp/wire/skeleton.js');

function asyncFamily(applyAsync, over = {}) {
  return {
    type: 'test-async-mutation', ackType: 'test-async-ack', replayKind: 'frequency',
    subject: (msg) => ({ thing: msg.thing }),
    store: () => ({}), gate: () => null,
    applyAsync,
    rememberId: (result) => result.id || null,
    fromCached: (ctx, cached) => cached,
    ack: (result) => ({ reason: result.reason, detail: result.detail }),
    broadcasts: () => ({ primary: { type: 'test-delta' } }),
    ...over,
  };
}

test('an applyAsync family returns later', async () => {
  const ctx = { replayCache: new ReplayCache() };
  let release;
  let calls = 0;
  const family = asyncFamily(() => { calls++; return new Promise((resolve) => { release = resolve; }); });
  let persisted = 0;
  const msg = { type: 'test-async-mutation', clientMutationId: 'a1', thing: 'T' };
  const out = skeleton.run(family, ctx, { controllerId: 'c' }, msg, () => { persisted++; });
  assert.equal(out.ack, null);
  assert.deepEqual(out.broadcasts, []);
  assert.ok(out.later instanceof Promise);
  await new Promise(setImmediate);
  const replay = skeleton.run(family, ctx, { controllerId: 'c' }, msg, () => { persisted++; });
  assert.equal(replay.ack, null, 'a replay while pending waits too');
  assert.equal(ctx.replayCache.get('frequency', 'a1'), null, 'nothing cached before it settles');
  release({ ok: true, id: 'X' });
  const done = await out.later;
  assert.deepEqual(done.ack, { version: 1, type: 'test-async-ack', clientMutationId: 'a1', thing: 'T', ok: true, reason: undefined, detail: undefined });
  assert.deepEqual(done.broadcasts, [{ type: 'test-delta' }]);
  assert.equal(persisted, 1);
  const again = await replay.later;
  assert.deepEqual(again.ack, done.ack);
  assert.deepEqual(again.broadcasts, [], 'a replay broadcasts nothing');
  assert.equal(ctx.replayCache.get('frequency', 'a1').ok, true);
  const cached = skeleton.run(family, ctx, { controllerId: 'c' }, msg, () => {});
  assert.deepEqual(cached.ack, done.ack, 'settled: the cache answers at once');
  assert.equal(calls, 1);
  assert.equal(persisted, 1);
});

test('an applyAsync refusal carries `unaudited` when the family says so; a throw is INTERNAL_ERROR', async () => {
  const ctx = { replayCache: new ReplayCache() };
  const refused = skeleton.run(asyncFamily(async () => ({ ok: false, reason: 'NOT_FOUND', detail: 'no', unaudited: true })), ctx, {}, { clientMutationId: 'r1' }, () => {});
  const r = await refused.later;
  assert.deepEqual([r.ack.ok, r.ack.reason, r.unaudited, r.broadcasts], [false, 'NOT_FOUND', true, []]);
  const crcLog = (await import('../src/log.js')).default;
  const cap = crcLog.capture();
  let t;
  try {
    t = await skeleton.run(asyncFamily(async () => { throw new Error('boom'); }), ctx, {}, { clientMutationId: 't1' }, () => {}).later;
  } finally { cap.stop(); }
  assert.deepEqual([t.ack.ok, t.ack.reason, t.unaudited], [false, 'INTERNAL_ERROR', true], 'crc-sync\'s own refusal is audited by the tap');
  assert.equal(ctx.replayCache.pendingOf('frequency', 't1'), null, 'nothing left pending');
});

test('an ack that throws even for the refusal still settles: a waiting replay is never left hanging', async () => {
  const ctx = { replayCache: new ReplayCache() };
  let release;
  const family = asyncFamily(() => new Promise((resolve) => { release = resolve; }), { ack: () => { throw new Error('ack broke'); } });
  const msg = { clientMutationId: 'h1' };
  const crcLog = (await import('../src/log.js')).default;
  const cap = crcLog.capture();
  try {
    const first = skeleton.run(family, ctx, {}, msg, () => {});
    await new Promise(setImmediate);
    const replay = skeleton.run(family, ctx, {}, msg, () => {});
    release({ ok: true });
    await assert.rejects(first.later, /ack broke/);
    await assert.rejects(replay.later, /ack broke/, 'the replay settles too (its own ack throws the same way)');
    assert.equal(ctx.replayCache.pendingOf('frequency', 'h1'), null, 'nothing left pending');
  } finally { cap.stop(); }
});

test('ws-hub sends later\'s ack while the socket is open, and always delivers its broadcasts', async () => {
  const WebSocketMod = (await import('ws')).default;
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore() });
  const delivered = [];
  hub._deliver = (out) => { delivered.push(out.broadcasts || []); };
  for (const readyState of [WebSocketMod.OPEN, WebSocketMod.CLOSED]) {
    delivered.length = 0;
    const frame = { type: 'test-delta' };
    const later = Promise.resolve({ ack: { type: 'test-ack', ok: true }, broadcasts: [frame] });
    hub._efsp = { handleMessage: () => ({ ack: null, broadcasts: [], later }) };
    const sent = [];
    const ws = { readyState, send: (s) => sent.push(JSON.parse(s)) };
    hub._onMessage(ws, { controllerId: 'c' }, JSON.stringify({ type: 'efsp-frequency-mutation' }));
    assert.deepEqual(sent, [], 'no ack before it settles');
    await later; await new Promise(setImmediate);
    assert.deepEqual(sent, readyState === WebSocketMod.OPEN ? [{ type: 'test-ack', ok: true }] : []);
    assert.deepEqual(delivered, [[], [frame]], 'the placeholder, then the settled broadcasts');
  }
});
