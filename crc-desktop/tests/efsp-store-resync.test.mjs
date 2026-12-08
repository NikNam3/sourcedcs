/* SYNC-B-C (crc-sync docs/adr/0106): a synced store heals by itself. A lost delta, a restarted store and a missed
 * heartbeat each end in ONE efsp-resync naming that store and the slice replacing its client state. Since state model
 * stage 2 the airspaces are the one synced store (crc-sync stores.js STORE_SYNC). Unit level: efsp-state.js's position
 * bookkeeping, then the real efsp-ws.js / efsp-messages.js through the registry. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import './helpers/client-env.mjs';
import { freshGraph } from './helpers/fresh-graph.mjs';

const KEYS = ['airspaces'];
const snap = () => ({
  facilities: ['INCIRLIK'], positions: [],
  airspaces: [{ airspaceId: 'A1', defRev: 1, definition: {} }],
  storeSeqs: Object.fromEntries(KEYS.map(k => [k, 3])), storeEpochs: Object.fromEntries(KEYS.map(k => [k, `e-${k}`])),
});

async function load() {
  const g = freshGraph();
  const S = await g.import('panels/efsp/efsp-state.js');
  const C = await g.import('panels/efsp/sync-cursor.js');
  S._resetEfspStateForTest();
  S.applyEfspSnapshot(snap());
  return { S, C, g };
}

test('the client syncs exactly the stores crc-sync syncs', async () => {
  const { S } = await load();
  const { STORE_SYNC } = createRequire(import.meta.url)('../../crc-sync/src/efsp/stores.js');
  assert.deepEqual(S.STORE_SYNC.map(d => d.key), STORE_SYNC.map(d => d.key));
  for (const d of STORE_SYNC) {
    const c = S.STORE_SYNC.find(x => x.key === d.key);
    assert.equal(c.seqKey, d.seqKey); assert.equal(c.epochKey, d.epochKey); assert.equal(c.gapFromDeltas, d.gapFromDeltas);
  }
});

test('the snapshot names the store position; a store it does not name is held as nothing', async () => {
  const { S, C } = await load();
  assert.deepEqual(S.getEfspStoreSync('airspaces'), { seq: 3, epoch: 'e-airspaces' });
  const s = snap(); delete s.storeSeqs.airspaces; delete s.storeEpochs.airspaces;
  S.applyEfspSnapshot(s);
  assert.equal(S.getEfspStoreSync('airspaces'), null);
  assert.equal(C.resyncPositionOf('store:airspaces'), null);
});

test('airspaces: the next delta is adopted, a skipped one asks at once, another epoch asks at once', async () => {
  const { S, C } = await load();
  const [key, seqKey, epochKey, e] = ['airspaces', 'airspaceSeq', 'airspaceEpoch', 'e-airspaces'];
  assert.deepEqual(S.efspFrameGapsOf({ [seqKey]: 4, [epochKey]: e }), []);
  assert.equal(S.getEfspStoreSync(key).seq, 4);
  assert.deepEqual(S.efspFrameGapsOf({ [seqKey]: 4, [epochKey]: e }), [], 'an ack repeating its delta is no gap');
  assert.deepEqual(S.efspFrameGapsOf({ [seqKey]: 6, [epochKey]: e }), [`store:${key}`]);
  assert.equal(S.getEfspStoreSync(key).seq, 4, 'a jump is never adopted');
  assert.deepEqual(S.efspFrameGapsOf({ [seqKey]: 5, [epochKey]: 'other' }), [`store:${key}`]);
  assert.equal(S.getEfspStoreSync(key).epoch, e);
  assert.deepEqual(S.efspFrameGapsOf({ [seqKey]: 5 }), [], 'no epoch on the frame: not a change');
  // the heartbeat: behind on two beats, epoch at once, equal resets
  const beat = (seq, epoch = e) => ({ stores: { [key]: { seq, epoch } } });
  assert.deepEqual(C.heartbeatGaps(beat(7)), []);
  assert.deepEqual(C.heartbeatGaps(beat(7)), [`store:${key}`]);
  assert.deepEqual(C.heartbeatGaps(beat(5)), []);
  assert.deepEqual(C.heartbeatGaps(beat(5, 'restarted')), [`store:${key}`]);
  // the slice replaces the state and adopts the position
  assert.deepEqual(S.applyEfspStoreSlices({ [key]: { seq: 9, epoch: 'new', slice: [{ airspaceId: 'A2', defRev: 1, definition: {} }] } }), [key]);
  assert.deepEqual(S.getEfspStoreSync(key), { seq: 9, epoch: 'new' });
  assert.deepEqual(S.getAllEfspAirspaces().map(a => a.airspaceId), ['A2']);
  assert.deepEqual(C.resyncPositionOf(`store:${key}`), { stores: { [key]: { lastSeq: 9, epoch: 'new' } } });
});

test('a heartbeat for a store we hold no position for changes nothing', async () => {
  const { C } = await load();
  assert.deepEqual(C.heartbeatGaps({ stores: { nope: { seq: 9, epoch: 'x' } } }), []);
  assert.deepEqual(C.heartbeatGaps({}), []);
});

// ── through the registry: the request, one in flight, the reply ──────────────
async function wired() {
  const g = freshGraph();
  const S = await g.import('panels/efsp/efsp-state.js');
  const ws = await g.import('panels/efsp/efsp-ws.js');
  const reg = await g.import('panels/efsp/efsp-message-registry.js');
  for (const m of ['efsp-messages', 'airspace-panel']) await g.import(`panels/efsp/${m}.js`);
  S._resetEfspStateForTest();
  S.applyEfspSnapshot(snap());
  const sent = [];
  ws.setEfspSender('_sendEfsp', (m) => sent.push(m));
  const resyncs = () => sent.filter(m => m.type === 'efsp-resync');
  return { S, ws, reg, sent, resyncs };
}

test('a skipped airspace delta asks for one airspace resync, a second is held while it is in flight, the reply heals it', async () => {
  const { S, reg, resyncs } = await wired();
  reg.dispatchEfspMessage({ type: 'efsp-airspace-delta', airspaceSeq: 5, airspaceEpoch: 'e-airspaces', airspaces: { updated: [], removed: [] } });
  assert.deepEqual(resyncs(), [{ version: 1, type: 'efsp-resync', stores: { airspaces: { lastSeq: 3, epoch: 'e-airspaces' } } }]);
  reg.dispatchEfspMessage({ type: 'efsp-airspace-delta', airspaceSeq: 6, airspaceEpoch: 'e-airspaces', airspaces: { updated: [], removed: [] } });
  assert.equal(resyncs().length, 1, 'one in flight');
  reg.dispatchEfspMessage({ type: 'efsp-resync-reply', answer: 'stores', stores: { airspaces: { seq: 6, epoch: 'e-airspaces', slice: [{ airspaceId: 'A9', defRev: 2, definition: {} }] } } });
  assert.deepEqual(S.getAllEfspAirspaces().map(a => a.airspaceId), ['A9']);
  assert.deepEqual(S.getEfspStoreSync('airspaces'), { seq: 6, epoch: 'e-airspaces' });
  reg.dispatchEfspMessage({ type: 'efsp-airspace-delta', airspaceSeq: 8, airspaceEpoch: 'e-airspaces', airspaces: { updated: [], removed: [] } });
  assert.equal(resyncs().length, 2, 'answered, so a new gap may ask again');
});

test('a heartbeat two beats behind asks for the store; an epoch change asks at once', async () => {
  const { reg, resyncs } = await wired();
  const beat = (stores) => ({ type: 'efsp-heartbeat', stores });
  reg.dispatchEfspMessage(beat({ airspaces: { seq: 4, epoch: 'e-airspaces' } }));
  assert.equal(resyncs().length, 0);
  reg.dispatchEfspMessage(beat({ airspaces: { seq: 4, epoch: 'e-airspaces' } }));
  assert.deepEqual(resyncs().map(m => Object.keys(m.stores)).flat(), ['airspaces']);
});

test('a lost reply is retried after ten heartbeats', async () => {
  const { reg, resyncs } = await wired();
  const beat = { type: 'efsp-heartbeat', stores: { airspaces: { seq: 3, epoch: 'other' } } };
  reg.dispatchEfspMessage(beat);
  assert.equal(resyncs().length, 1);
  for (let i = 0; i < 8; i++) reg.dispatchEfspMessage(beat);
  assert.equal(resyncs().length, 1);
  reg.dispatchEfspMessage(beat);
  reg.dispatchEfspMessage(beat);
  assert.equal(resyncs().length, 2);
});

test('every store has a redraw, and a slice redraws through it instead of dispatching a synthetic frame', async () => {
  const { S, reg } = await wired();
  assert.deepEqual(reg.registeredEfspStoreRedraws(), S.STORE_SYNC.map(d => d.key).sort());
  const dispatched = [];
  reg.addEfspMessageObserver((m) => dispatched.push(m.type));
  reg.dispatchEfspMessage({ type: 'efsp-resync-reply', answer: 'stores', stores: { airspaces: { seq: 4, epoch: 'e-airspaces', slice: [] } } });
  assert.deepEqual(dispatched, ['efsp-resync-reply'], 'no efsp-airspace-delta was faked');
  assert.deepEqual(S.getAllEfspAirspaces(), []);
});
