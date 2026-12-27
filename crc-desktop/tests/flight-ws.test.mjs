/* The flight wire's client half (STATE-MODEL-PLAN-S3 Task 6): the senders and their acks, the resync, the refusals as
   words. The messages are checked by crc-sync's own checker and answered by its own wire. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { wireKit } from '../../crc-sync/tests/helpers/flight-wire-kit.mjs';

const require = createRequire(import.meta.url);
const { checkMessage } = require('../../crc-sync/src/flight-runtime/wire/messages.js');
const { REFUSALS } = require('../../crc-sync/src/flight/refusal.js');
const wire = (frame) => JSON.parse(JSON.stringify(frame));

async function load() {
  const g = freshGraph();
  const m = Object.fromEntries(await Promise.all(Object.entries({
    efsp: 'panels/efsp/efsp-ws.js', registry: 'panels/efsp/efsp-message-registry.js', bus: 'panels/efsp/efsp-change-bus.js',
    ws: 'panels/flight/flight-ws.js', store: 'panels/flight/flight-store.js', selection: 'panels/flight/selection.js',
    messages: 'panels/flight/flight-messages.js', kept: 'panels/efsp/efsp-messages.js',
  }).map(async ([k, f]) => [k, await g.import(f)])));
  const sent = [];
  m.efsp.setEfspSender('_sendEfsp', (msg) => { sent.push(wire(msg)); return true; });
  return { ...m, sent, dispatch: (f) => m.registry.dispatchEfspMessage(wire(f)) };
}

const SNAPSHOT = { version: 1, type: 'flight-snapshot', flightSeq: 5, flightEpoch: 'e1', missionId: 'm', hats: ['CD'], records: [],
  relations: [], requests: [], places: [], shipAircraft: [], ways: [], views: {}, sections: {}, options: {}, items: [] };
const beat = (flightSeq, flightEpoch = 'e1') => ({ version: 1, type: 'efsp-heartbeat', flightSeq, flightEpoch });

test('every sender\'s message passes the server\'s check, with a fresh id each', async () => {
  const { ws, sent } = await load();
  const read = { facts: { vertical: 3 }, relations: { rel4: 0 } };
  ws.sendEntry('CD', 'f1', '240', read);
  ws.sendAnswer('CD', 'r1', 'grant', { asOffered: true });
  ws.sendAnswer('CD', 'r1', 'refuse');
  ws.sendUndo('CD', 'f1');
  ws.sendCreate('CD', { callsign: 'VIPER11', rules: 'IFR', airborne: false });
  ws.sendEnd('CD', 'f1');
  ws.sendBind('CD', 'f1', 't7');
  ws.sendView('CD', 'f1', { remarks: 'X' });
  ws.askWords('CD', 'f1');
  ws.askWords('CD', 'f1', 'L090 060');
  assert.equal(sent.length, 10);
  for (const m of sent) {
    assert.equal(m.version, 1);
    assert.equal(checkMessage(m).refusal, undefined, `${m.type}: ${JSON.stringify(checkMessage(m).refusal)}`);
  }
  assert.equal(new Set(sent.map(m => m.clientMutationId)).size, sent.length);
  assert.deepEqual(sent[0].basedOn, read);
});

test('each ack answers its own promise; the valid words come as an answer too', async () => {
  const { ws, sent, dispatch } = await load();
  const w = wireKit();
  const me = w.session('alice', ['CD']);
  dispatch(me.snapshot);
  const answer = (m) => { const r = w.wire.handle(me, m); dispatch(r.ack); for (const f of w.deliver(r.frames).get(me)) dispatch(f); };
  const a = ws.sendCreate('CD', { callsign: 'VIPER11', rules: 'IFR', airborne: false });
  const b = ws.sendCreate('CD', { callsign: 'VIPER11', rules: 'IFR', airborne: false });
  answer(sent[0]); answer(sent[1]);
  assert.equal((await a).ok, true);
  assert.deepEqual([(await b).ok, (await b).refusal.code], [false, 'CALLSIGN_IN_USE']);
  const f = w.flightNamed('VIPER11').id;
  const words = ws.askWords('CD', f);
  answer(sent[2]);
  const got = await words;
  assert.equal(got.ok, true);
  assert.ok(got.parts[0].words.some(x => x.text === 'C' || x.open), JSON.stringify(got.parts));
  const gone = ws.askWords('CD', 'f99');
  answer(sent[3]);
  assert.equal((await gone).refusal.code, 'UNKNOWN_SUBJECT');
});

test('a dead socket answers at once; a dropped one answers what was open (Review Focus 5)', async () => {
  const { ws, efsp } = await load();
  const open = ws.sendEntry('CD', 'f1', '240', { facts: {}, relations: {} });
  efsp.orphanEfspAcks();
  assert.deepEqual(await open, { ok: false, refusal: { code: 'CONNECTION_LOST', detail: 'the connection to crc-sync dropped before the answer came' } });
  efsp.setEfspSender('_sendEfsp', () => false);
  assert.deepEqual(await ws.sendUndo('CD', 'f1'), { ok: false, refusal: { code: 'NOT_CONNECTED', detail: 'not connected to crc-sync' } });
});

test('a missed change or another lifetime asks for one resync, and for no second while it is under way', async () => {
  const { sent, dispatch, store } = await load();
  const resyncs = () => sent.filter(m => m.type === 'flight-resync').length;
  dispatch(beat(9));
  assert.equal(resyncs(), 0, 'no snapshot yet: the one sent at connect answers');
  dispatch(SNAPSHOT);
  dispatch(beat(5)); dispatch(beat(6));
  assert.equal(resyncs(), 0, 'ahead once: the delta may be under way');
  dispatch(beat(6));
  assert.equal(resyncs(), 1);
  assert.equal(checkMessage(sent.at(-1)).refusal, undefined);
  for (let i = 0; i < 9; i++) dispatch(beat(6));
  assert.equal(resyncs(), 1);
  dispatch(beat(6));
  assert.equal(resyncs(), 2, 'ten beats without an answer: asked again');
  dispatch({ ...SNAPSHOT, flightSeq: 6 });
  dispatch(beat(6)); dispatch(beat(6)); dispatch(beat(6));
  assert.equal(resyncs(), 2);
  dispatch(beat(6, 'e2'));
  assert.equal(resyncs(), 3, 'another lifetime at once');
  dispatch({ ...SNAPSHOT, flightEpoch: 'e2' });
  const empty = { updated: [], removed: [] };
  const delta = { version: 1, type: 'flight-delta', flightEpoch: 'e2', records: empty, relations: empty, requests: empty, places: empty, shipAircraft: empty, ways: empty,
    views: {}, sections: {}, options: {}, items: [] };
  dispatch({ ...delta, flightSeq: 5 }); dispatch({ ...delta, flightSeq: 4 });
  assert.equal(resyncs(), 3, 'one held already is dropped');
  dispatch({ ...delta, flightSeq: 8 });
  assert.equal(resyncs(), 4, 'a gap at once');
  assert.equal(store.flightPosition().seq, 5);
});

test('the frames mark the bus: flights on what changed, selection on a click', async () => {
  const { bus, dispatch, selection } = await load();
  const heard = [];
  bus.onEfspChanged('flights', () => heard.push('flights'));
  bus.onEfspChanged('selection', () => heard.push('selection'));
  const w = wireKit({ over: { mayCreate: () => true } });
  const me = w.session('alice', ['CD']);
  w.session('bob', ['LC']);
  dispatch(me.snapshot);
  assert.deepEqual(heard.splice(0), ['flights']);
  const create = (s, hat, callsign) => {
    for (const f of w.ok(s, 'flight-create', { hat, callsign, rules: 'IFR', airborne: false }).out.get(me)) dispatch(f);
  };
  create(me, 'CD', 'VIPER11');
  assert.deepEqual(heard.splice(0), ['flights']);
  create(w.session('carl', ['GC']), 'GC', 'COLT21');
  assert.deepEqual(heard.splice(0), [], 'someone else\'s strip: nothing to redraw');
  selection.selectStrip(w.flightNamed('VIPER11').id, 'CD');
  selection.clearSelection();
  selection.clearSelection();
  assert.deepEqual(heard, ['selection', 'selection']);
});

test('every refusal the server or the client can give has a short sentence', async () => {
  const { refusalWords } = await freshGraph().import('panels/flight/refusal-words.js');
  const extras = { detail: 'TARSUS', by: 'KONYA_AP', candidates: ['LTAG/05', 'LTAG/23'], heldBy: 'f12' };
  for (const code of [...Object.keys(REFUSALS), 'INTERNAL_ERROR', 'NOT_CONNECTED', 'CONNECTION_LOST']) {
    for (const r of [{ code }, { code, ...extras }]) {
      const text = refusalWords(r);
      assert.ok(text.length > 0 && text.length <= 60, `${code}: "${text}"`);
      assert.ok(!text.includes(code) && !/undefined|null/.test(text), `${code}: "${text}"`);
    }
  }
  assert.equal(refusalWords({ code: 'NOT_WRITER', by: 'LC' }), 'LC may, not you');
  assert.equal(refusalWords({ code: 'SOMETHING_NEW' }), 'refused');
});
