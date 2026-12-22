/* A change of an area goes out and its answer comes back (panels/airspace/airspace-ws.js); nothing is shown before the server answered. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { airspaceFrames, as, booked, LOW } from './helpers/airspace-frames.mjs';

const { CODES } = createRequire(import.meta.url)('../../crc-sync/src/airspace/refusal.js');

async function load() {
  const g = freshGraph();
  const ws = await g.import('panels/efsp/efsp-ws.js');
  const { dispatchEfspMessage } = await g.import('panels/efsp/efsp-message-registry.js');
  await g.import('panels/airspace/airspace-messages.js');
  const { sendAirspaceChange } = await g.import('panels/airspace/airspace-ws.js');
  const { refusalWords } = await g.import('panels/flight/refusal-words.js');
  const sent = [];
  ws.setEfspSender('_sendEfsp', (m) => { sent.push(m); return true; });
  return { g, ws, sent, dispatch: dispatchEfspMessage, send: sendAirspaceChange, words: refusalWords };
}

test('the server takes the message as it is sent, and its answer is the promise', async () => {
  const { sent, send, dispatch, words } = await load();
  const k = await airspaceFrames({ bookings: [booked(1, LOW, '1800', '1930'), booked(3, LOW, '1945', '2045', ['UZI31'])] });
  const through = async (change) => {
    const answer = send(change);
    dispatch(await k.wire.handle(as('OPS'), JSON.parse(JSON.stringify(sent.at(-1)))));
    return answer;
  };
  assert.deepEqual(await through({ kind: 'line', text: 'MOAE COLD' }), { ok: true });
  const no = await through({ kind: 'book', airspaceId: 'MOAE', block: '090B180', end: '2000' });
  assert.equal(no.ok, false);
  assert.equal(words(no.refusal), '5000–15000 booked 1945–2045 UZI31');
});

test('a lost connection answers CONNECTION_LOST and keeps what is known; a dead one NOT_CONNECTED', async () => {
  const { g, ws, send, dispatch } = await load();
  const store = await g.import('panels/airspace/airspace-store.js');
  dispatch((await airspaceFrames()).frame('OPS'));
  const open = send({ kind: 'line', text: 'MOAE HOT' });
  ws.redeclareEfspPositions();
  assert.deepEqual(await open, { ok: false, refusal: { code: 'CONNECTION_LOST', detail: 'the connection to crc-sync dropped before the answer came' } });
  assert.equal(store.airspaceAreas().length, 12);
  ws.setEfspSender('_sendEfsp', () => false);
  assert.deepEqual(await send({ kind: 'line', text: 'MOAE HOT' }), { ok: false, refusal: { code: 'NOT_CONNECTED', detail: 'not connected to crc-sync' } });
});

test('every airspace refusal has a short sentence', async () => {
  const { words } = await load();
  const conflict = { block: '5000–15000', start: '1945', end: '2045', callsigns: ['UZI31', 'UZI32', 'UZI33', 'UZI34', 'UZI35', 'UZI36'] };
  for (const code of CODES) {
    for (const r of [{ code }, { code, detail: 'MOAE', by: ['OPS', 'CTR'], candidates: [], conflict }]) {
      const text = words(r);
      assert.ok(text.length > 0 && text.length <= 60, `${code}: "${text}"`);
      assert.ok(text !== 'refused' || code === 'SOT_REFUSED', code);
      assert.ok(!text.includes(code) && !/undefined|null/.test(text), `${code}: "${text}"`);
    }
  }
  assert.equal(words({ code: 'NOT_YOURS', by: ['OPS', 'CTR'] }), 'OPS or CTR may, not you');
  assert.equal(words({ code: 'AIRSPACE_COLD', detail: 'MOAE is cold' }), 'MOAE is cold');
});
