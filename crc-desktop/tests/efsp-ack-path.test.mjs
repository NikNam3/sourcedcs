/* DESK-ACKS: the one ack path. sendEfsp(msg, { onAck }) keeps a cmid -> continuation map, settleEfspAck() runs it once,
   a send the socket could not carry answers NOT_CONNECTED, and a reconnect answers CONNECTION_LOST to every request in
   flight. Since state model stage 2 (Task 17) the senders are the airspace, frequency and conflict-suppress ones: nothing
   is replayed after a reconnect. */

import test from 'node:test';
import assert from 'node:assert/strict';

import './helpers/client-env.mjs';
import { freshGraph } from './helpers/fresh-graph.mjs';

async function load() {
  const g = freshGraph();
  const ws = await g.import('panels/efsp/efsp-ws.js');
  const sent = [];
  ws.setEfspSender('_sendEfsp', (m) => { sent.push(m); return true; });
  return { ws, sent };
}

test('an onAck continuation runs once, with the ack, and its return says whether it handled the outcome', async () => {
  const { ws, sent } = await load();
  const heard = [];
  const id = ws.sendEfspAirspaceMutation('CTR', 'AS1', 1, { kind: 'X' }, {}, { onAck: (ack) => { heard.push(ack.ok); return true; } });
  assert.equal(sent.at(-1).clientMutationId, id);
  assert.equal(ws.settleEfspAck({ clientMutationId: id, ok: true }), true);
  assert.deepEqual(heard, [true]);
  assert.equal(ws.settleEfspAck({ clientMutationId: id, ok: true }), false, 'a second ack for it finds no continuation');
  assert.equal(heard.length, 1);
  const id2 = ws.sendEfspAirspaceMutation('CTR', 'AS1', 1, { kind: 'X' }, {}, { onAck: () => false });
  assert.equal(ws.settleEfspAck({ clientMutationId: id2, ok: false }), false, 'returning anything but true leaves the default surface to the caller');
  assert.equal(ws.settleEfspAck({ clientMutationId: 'nobody-sent-this', ok: false }), false);
});

test('every family sender takes the same trailing { onAck }', async () => {
  const { ws, sent } = await load();
  const ids = [];
  const on = (n) => ({ onAck: () => { ids.push(n); } });
  const sends = [
    () => ws.sendEfspAirspaceMutation('CTR', 'AS1', 1, { kind: 'X' }, {}, on('airspace')),
    () => ws.sendEfspFrequencyMutation('GC', 'INCIRLIK', { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 371.35 }, on('frequency')),
    () => ws.sendEfspConflictSuppress('AP', 'c1', true, on('suppress')),
  ];
  for (const send of sends) ws.settleEfspAck({ clientMutationId: send(), ok: true });
  assert.equal(ids.length, sends.length);
  assert.equal(sent.length, sends.length);
});

test('a send the socket could not carry answers NOT_CONNECTED, after the caller has the id', async () => {
  const { ws } = await load();
  ws.setEfspSender('_sendEfsp', () => false);
  let heard = null;
  const id = ws.sendEfspFrequencyMutation('GC', 'INCIRLIK', { kind: 'X' }, { onAck: (ack) => { heard = ack; } });
  assert.equal(heard, null, 'not synchronously: the caller stores the id first');
  await Promise.resolve();
  assert.equal(heard.clientMutationId, id);
  assert.equal(heard.ok, false);
  assert.equal(heard.reason, 'NOT_CONNECTED');
});

test('a (re)connect answers CONNECTION_LOST to every request in flight', async () => {
  const { ws } = await load();
  const heard = {};
  const a = ws.sendEfspAirspaceMutation('CTR', 'AS1', 1, { kind: 'X' }, {}, { onAck: (x) => { heard.airspace = x.reason; } });
  ws.sendEfspFrequencyMutation('GC', 'INCIRLIK', { kind: 'X' }, { onAck: (x) => { heard.frequency = x.reason; } });
  ws.redeclareEfspPositions();
  assert.deepEqual(heard, { airspace: 'CONNECTION_LOST', frequency: 'CONNECTION_LOST' });
  assert.equal(ws.settleEfspAck({ clientMutationId: a, ok: true }), false, 'the orphaned one is gone');
});

test('the Board senders are gone with the Board (stage 3 sends on the flight wire)', async () => {
  const { ws } = await load();
  for (const name of ['sendEfspMutation', 'sendEfspUndo', 'sendEfspCreateStrip', 'replayPendingEfspMutations']) {
    assert.equal(ws[name], undefined, name);
  }
  assert.throws(() => ws.setEfspSender('sendEfspMutation', () => {}), TypeError);
});
