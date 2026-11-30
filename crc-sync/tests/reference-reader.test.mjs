import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import crcLog from '../src/log.js';

// crc-sync's reader of the SOT's theaters and airfields (docs/wip/DES-SSOT-P05.md §5.4): read at start and at every
// mission load, the last answers kept in memory.
const { createReferenceReader } = createRequire(import.meta.url)('../src/reference-reader.js');

const THEATERS = { state: 'OK', asOf: 't1', value: [{ key: 'Syria', record: { utcOffsetHours: 3, transitionAltFt: 10000 } }] };
const AIRFIELDS = { state: 'OK', asOf: 't1', value: [] };

function fakeSot(answers) {
  const calls = [];
  let open = 0;
  return {
    calls,
    async get(domain, item) {
      assert.equal(open, 0, 'one read at a time');
      open++;
      calls.push(`${domain}/${item}`);
      await new Promise((r) => setImmediate(r));
      open--;
      const a = answers[domain];
      return typeof a === 'function' ? a() : a;
    },
  };
}

test('refresh reads theaters/all, then airfields/all, one at a time, and calls onAnswer after each', async () => {
  const sot = fakeSot({ theaters: THEATERS, airfields: AIRFIELDS });
  const seen = [];
  const reader = createReferenceReader({ sot, onAnswer: (kind, known) => seen.push([kind, known, sot.calls.length]) });
  assert.equal(reader.theaters(), null);
  assert.equal(reader.airfields(), null);
  await reader.refresh();
  assert.deepEqual(sot.calls, ['theaters/all', 'airfields/all']);
  assert.deepEqual(seen, [['theaters', THEATERS, 1], ['airfields', AIRFIELDS, 2]]);
  assert.equal(reader.theaters(), THEATERS);
  assert.equal(reader.airfields(), AIRFIELDS);
});

test('an old answer is kept, marked old; a NONE replaces it', async (t) => {
  const cap = crcLog.capture(); t.after(() => cap.stop());
  let theaters = { ...THEATERS, old: true };
  const reader = createReferenceReader({ sot: fakeSot({ theaters: () => theaters, airfields: AIRFIELDS }) });
  await reader.refresh();
  assert.equal(reader.theaters().old, true);
  assert.equal(reader.theaters().value[0].key, 'Syria');
  theaters = { state: 'NONE', reason: 'UNAUTHORIZED' };
  await reader.refresh();
  assert.deepEqual(reader.theaters(), theaters);
});

test('no answer: one log line per kind, not one per refresh; an OK answer re-arms it', async (t) => {
  const cap = crcLog.capture(); t.after(() => cap.stop());
  let theaters = { state: 'NONE', reason: 'UNREACHABLE' };
  const reader = createReferenceReader({ sot: fakeSot({ theaters: () => theaters, airfields: { state: 'NONE', reason: 'UNREACHABLE' } }) });
  await reader.refresh();
  await reader.refresh();
  const warns = () => cap.records.filter((r) => r.level === 'warn').map((r) => r.ctx.kind);
  assert.deepEqual(warns().sort(), ['airfields', 'theaters']);
  theaters = THEATERS;
  await reader.refresh();
  theaters = { state: 'NONE', reason: 'UNREACHABLE' };
  await reader.refresh();
  assert.deepEqual(warns().sort(), ['airfields', 'theaters', 'theaters']);
});

test('a null sot keeps both null; refresh reads nothing and logs once per kind', async (t) => {
  const cap = crcLog.capture(); t.after(() => cap.stop());
  const seen = [];
  const reader = createReferenceReader({ sot: null, onAnswer: (...a) => seen.push(a) });
  await reader.refresh();
  await reader.refresh();
  assert.equal(reader.theaters(), null);
  assert.equal(reader.airfields(), null);
  assert.deepEqual(seen, []);
  assert.equal(cap.records.filter((r) => r.level === 'warn').length, 2);
});

test('a refresh while one runs gives one more read after it, not two at once', async () => {
  const sot = fakeSot({ theaters: THEATERS, airfields: AIRFIELDS });
  const reader = createReferenceReader({ sot });
  await Promise.all([reader.refresh(), reader.refresh(), reader.refresh()]);
  assert.deepEqual(sot.calls, ['theaters/all', 'airfields/all', 'theaters/all', 'airfields/all']);
});

test('a read that throws keeps the last answer and does not stop the next kind', async (t) => {
  const cap = crcLog.capture(); t.after(() => cap.stop());
  let fail = false;
  const reader = createReferenceReader({ sot: fakeSot({ theaters: () => { if (fail) throw new Error('boom'); return THEATERS; }, airfields: AIRFIELDS }) });
  await reader.refresh();
  fail = true;
  await reader.refresh();
  assert.equal(reader.theaters(), THEATERS);
  assert.equal(reader.airfields(), AIRFIELDS);
});
