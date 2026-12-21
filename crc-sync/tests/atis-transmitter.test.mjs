// The ATIS transmitter (V26-PLAN-4A step 6, ADR 0187; what POST /api/atis-transmit did for a client's loop, now
// crc-sync's own): a field's broadcast played on its UHF and optional VHF records at once, again 5 s after both have
// played, until the loop stops it, which cancels what is in flight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createTransmitter } = require('../src/atis/transmitter.js');
const { transmitHz } = require('../src/atis/frequencies.js');

test('transmitHz: UHF first, a VHF outside the VHF band skipped with its problem, one transmit when both are equal', () => {
  assert.deepEqual(transmitHz('LTAG', { uhf: 251.1, vhf: 122.1 }), { hz: [251100000, 122100000], problem: null });
  assert.deepEqual(transmitHz('LTAG', { uhf: null, vhf: 122.1 }), { hz: [], problem: null });
  assert.deepEqual(transmitHz('LTAG', { uhf: 251.1, vhf: 251.1 }).hz, [251100000]);
  const bad = transmitHz('LTAG', { uhf: 251.1, vhf: 300 });
  assert.deepEqual(bad.hz, [251100000]);
  assert.match(bad.problem, /LTAG\/ATIS-VHF/);
});

function kit() {
  const s = { now: 0, sent: [], pending: [], cancelled: 0, warns: [] };
  const grpcClient = {
    transmitAtis(opts) {
      let settle;
      const promise = new Promise((resolve, reject) => { settle = { resolve, reject }; });
      const call = { cancel: () => { s.cancelled += 1; settle.reject(new Error('CANCELLED')); } };
      s.sent.push(opts);
      s.pending.push(settle);
      return { call, promise };
    },
  };
  const tx = createTransmitter({ grpcClient, coalition: 3, wallClock: { now: () => s.now }, log: { warn: (...a) => s.warns.push(a) } });
  return { s, tx };
}

const PLAY = { text: 'LTAG INFORMATION ALFA.', hz: [251100000, 122100000], position: { lat: 37, lon: 35.4, alt: 60 } };
const settleAll = async (s) => { s.pending.splice(0).forEach(p => p.resolve({ duration_ms: 1 })); await new Promise(r => setImmediate(r)); };

test('one play on every frequency at once; nothing more while it plays; again 5 s after both have played', async () => {
  const { s, tx } = kit();
  tx.keep('LTAG', PLAY);
  assert.deepEqual(s.sent.map(o => o.frequency), [251100000, 122100000]);
  assert.deepEqual(s.sent[0], { text: PLAY.text, frequency: 251100000, coalition: 3, position: PLAY.position, clientName: 'LTAG ATIS' });
  tx.keep('LTAG', PLAY);
  assert.equal(s.sent.length, 2);
  await settleAll(s);
  s.now = 4999; tx.keep('LTAG', PLAY);
  assert.equal(s.sent.length, 2);
  s.now = 5000; tx.keep('LTAG', { ...PLAY, text: 'LTAG INFORMATION BRAVO.' });
  assert.equal(s.sent.length, 4);
  assert.equal(s.sent[3].text, 'LTAG INFORMATION BRAVO.');
});

test('stop cancels what is in flight; the next keep starts at once', async () => {
  const { s, tx } = kit();
  tx.keep('LTAG', PLAY);
  tx.stop('LTAG');
  assert.equal(s.cancelled, 2);
  await new Promise(r => setImmediate(r));
  tx.keep('LTAG', PLAY);
  assert.equal(s.sent.length, 4);
  tx.stop('LTAN');
});

test('a failed transmit is warned once per field and error, and tried again after the pause', async () => {
  const { s, tx } = kit();
  for (let i = 0; i < 2; i += 1) {
    tx.keep('LTAG', PLAY);
    s.pending.splice(0).forEach(p => p.reject(new Error('not connected')));
    await new Promise(r => setImmediate(r));
    s.now += 5000;
  }
  assert.equal(s.sent.length, 4);
  assert.equal(s.warns.length, 1);
});
