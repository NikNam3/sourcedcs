import { test } from 'node:test';
import assert from 'node:assert/strict';
import WsHub from '../src/ws-hub.js';
import TrackStore from '../src/tracks.js';
import CollaborativeStore from '../src/collab-store.js';
import { fakeWs } from './helpers/ws.mjs';

// Narrowly scoped to the EFSP heartbeat message shape (guide §5.6 rule 5).
// The picture itself is ws-hub-coverage.test.mjs.


function fakeEfsp() {
  return { heartbeatStores: () => ({ airspaces: { seq: 3, epoch: 'e-A' } }) };
}
const fakeFlightWire = (flightSeq) => ({ heartbeat: () => ({ flightSeq, flightEpoch: 'e-F' }) });

test('_tick sends an efsp-heartbeat with the kept stores and the flight world\'s seq and epoch', () => {
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), efsp: fakeEfsp(), flightWire: fakeFlightWire(7) });
  const ws = fakeWs();
  hub._tick(ws, {});

  const heartbeat = ws.sent.find(m => m.type === 'efsp-heartbeat');
  assert.ok(heartbeat, 'no efsp-heartbeat message was sent');
  assert.deepEqual(heartbeat.stores, { airspaces: { seq: 3, epoch: 'e-A' } });
  assert.equal(heartbeat.flightSeq, 7);
  assert.equal(heartbeat.flightEpoch, 'e-F');
  assert.equal('boards' in heartbeat, false, 'the Board sequences went with the Board');
  assert.equal(Object.keys(heartbeat)[1], 'type', 'type stays the second key');
});

test('_tick sends a heartbeat on an otherwise-quiet tick — EFSP heartbeat is NOT gated on the track/collab early-return', () => {
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), efsp: fakeEfsp() });
  const ws = fakeWs();
  hub._tick(ws, {});

  assert.equal(ws.sent.length, 1); // heartbeat only — no track/collab delta, nothing changed
  assert.equal(ws.sent[0].type, 'efsp-heartbeat');
});

test('_tick sends no efsp-heartbeat when EFSP is absent (existing tracks-only callers unaffected)', () => {
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), efsp: null });
  const ws = fakeWs();
  hub._tick(ws, {});

  assert.equal(ws.sent.some(m => m.type === 'efsp-heartbeat'), false);
});

test('_tick sends nothing at all on a closed WebSocket, EFSP included', () => {
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), efsp: fakeEfsp() });
  const ws = { readyState: 3 /* CLOSED */, send: () => { throw new Error('must not send on a closed socket'); } };
  hub._tick(ws, {});
});
