// The asks for a held Position through the real hub (ws-hub.js sendPositionAsks, positionsGiven): who is sent what.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withPaths, STORES } from './helpers/with-paths.mjs';
withPaths('ws-hub-asks-test-', { ...STORES, CRCSYNC_EFSP_FACILITY_DIR: 'facilities' }).apply();
const { createEfsp } = await import('../src/efsp/index.js');
const { loadFacilities } = await import('../src/facility/load.js');
const WsHub = (await import('../src/ws-hub.js')).default;
const TrackStore = (await import('../src/tracks.js')).default;
const CollaborativeStore = (await import('../src/collab-store.js')).default;

const F = 'INCIRLIK';
const settled = () => new Promise(r => setImmediate(r));

function rig() {
  let hub = null;
  const efsp = createEfsp({ directory: loadFacilities({ env: process.env }).directory, env: process.env,
    onFrames: (f) => hub.deliverEfsp(f), onAsks: () => hub.sendPositionAsks(), onGiven: (ids) => hub.positionsGiven(ids) });
  hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), efsp });
  hub._wss = { clients: new Set() };
  const connect = (name) => {
    const on = {}, sent = [];
    const ws = { readyState: 1, send: (raw) => sent.push(JSON.parse(raw)), on: (ev, fn) => { on[ev] = fn; } };
    hub._wss.clients.add(ws);
    hub._onConnect(ws, { crcUser: { sub: name, name } });
    const say = async (type, more) => { on.message(JSON.stringify({ version: 1, type, clientMutationId: `${name}${sent.length}`, ...more })); await settled(); };
    const of = (type) => sent.filter(m => m.type === type);
    return { say, of, drop: () => { ws.readyState = 3; on.close(); }, set: (...signedOn) => say('efsp-set-positions', { facilityId: F, signedOn }), clear: () => { sent.length = 0; } };
  };
  return { connect };
}

test('the asker and the holder are sent the ask, nobody else; an answer or a sign-off ends it for both', async () => {
  const { connect } = rig();
  const [ann, bob, cem] = ['ann', 'bob', 'cem'].map(connect);
  await ann.set('GC', 'LC');
  await cem.set('CD');
  await bob.say('efsp-position-ask', { facilityId: F, positions: ['GC'] });
  for (const c of [ann, bob]) assert.deepEqual(c.of('efsp-position-asks').map(m => m.asks.map(a => [a.from, a.to, a.positions])), [[['bob', 'ann', ['GC']]]]);
  assert.equal(cem.of('efsp-position-asks').length, 0);
  await ann.set('LC');
  assert.deepEqual([ann, bob].map(c => c.of('efsp-position-asks').at(-1).asks), [[], []]);
});

test('a given Position: both are told what they are signed on to, with their flights; everyone the Positions', async () => {
  const { connect } = rig();
  const [ann, bob, cem] = ['ann', 'bob', 'cem'].map(connect);
  await ann.set('GC', 'LC');
  await bob.set('CD');
  await bob.say('efsp-position-ask', { facilityId: F, positions: ['GC'] });
  const { id } = ann.of('efsp-position-asks').at(-1).asks[0];
  for (const c of [ann, bob, cem]) c.clear();
  await ann.say('efsp-position-answer', { askId: id, answer: 'GIVE' });
  assert.deepEqual([ann, bob].map(c => c.of('efsp-positions-ack').filter(m => m.facilityId === F).map(m => [m.facilityId, m.signedOn])), [[[F, ['LC']]], [[F, ['CD', 'GC']]]]);
  for (const c of [ann, bob]) assert.equal(c.of('coverage').length, 1);
  assert.equal(cem.of('efsp-positions-ack').length, 0);
  const gc = cem.of('efsp-positions').filter(m => m.facilityId === F).at(-1).positions.find(p => p.positionId === 'GC');
  assert.equal(gc.primary.controllerId, 'bob');
  assert.equal(ann.of('efsp-position-answer-ack')[0].ok, true);
});

test('a window that connects while an ask is open is sent it, and an asker who goes takes it along', async () => {
  const { connect } = rig();
  const [ann, bob] = ['ann', 'bob'].map(connect);
  await ann.set('GC');
  await bob.say('efsp-position-ask', { facilityId: F, positions: ['GC'] });
  const again = connect('ann');
  assert.deepEqual(again.of('efsp-position-asks').map(m => m.asks.length), [1]);
  bob.drop();
  assert.deepEqual(again.of('efsp-position-asks').at(-1).asks, []);
});
