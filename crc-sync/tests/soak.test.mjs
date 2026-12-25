// The soak's own judgement (tools/soak/verdict.mjs, trend.mjs), and one short run of it, so a change of the wire or the
// composition root that breaks the soak shows here and not months later. The detectors: npm run soak:selfcheck.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { slope } from '../tools/soak/trend.mjs';
import { passed, verdict } from '../tools/soak/verdict.mjs';

const RUN = path.join(import.meta.dirname, '../tools/soak/run.mjs');

const sampleAt = (minute, more = {}) => ({ minute, heapMb: 30, active: 9, bytes: { 'flight-world.json': 100_000 }, tickMs: { 'flight-recheck': 5 }, ...more });
const hours = (n, more = () => ({})) => Array.from({ length: n * 12 }, (_, i) => sampleAt((i + 1) * 5, more((i + 1) / 12)));
const run = (more = {}) => ({ samples: hours(4), problems: [], logged: {}, checked: { clients: 9, bindings: 9 }, counts: { typed: 9 }, contacts: { APPROACH: 9 }, sorties: 9, resyncs: 0, ...more });
const failed = (result) => verdict(result).filter(l => l.ok === false).map(l => l.name);

test('slope is y per x', () => assert.equal(slope([[0, 1], [1, 3], [2, 5]]), 2));

test('a steady run passes, and growth in the warm-up does not count', () => {
  assert.deepEqual(failed(run()), []);
  assert.deepEqual(failed(run({ samples: hours(4, h => ({ heapMb: Math.min(h, 1) * 30 })) })), []);
});

test('each thing that grows fails its own line', () => {
  assert.deepEqual(failed(run({ samples: hours(4, h => ({ heapMb: 30 + 3 * h })) })), ['memory']);
  assert.deepEqual(failed(run({ samples: hours(4, h => ({ bytes: { 'flight-world.json': 200_000 * h } })) })), ['world file']);
  assert.deepEqual(failed(run({ samples: hours(4, h => ({ tickMs: { 'flight-recheck': 5 * h } })) })), ['speed']);
});

test('more strips are not a slower server', () => {
  assert.deepEqual(failed(run({ samples: hours(4, h => ({ active: 10 * h - 1, tickMs: { 'flight-recheck': 5 * h } })) })), []);
});

test('a short run is not judged on growth, and an idle one fails', () => {
  const short = verdict(run({ samples: hours(1) }));
  assert.equal(passed(short), true);
  assert.deepEqual(short.filter(l => l.ok === null).map(l => l.name), ['memory', 'world file', 'speed']);
  assert.deepEqual(failed(run({ counts: {} })), ['the run']);
});

test('a problem and a logged error fail', () => {
  assert.deepEqual(failed(run({ problems: [{ minute: 3, check: 'clients', what: 'x' }] })), ['clients in step']);
  assert.deepEqual(failed(run({ logged: { 'ERROR a: b': { count: 1 } } })), ['no errors']);
});

test('five minutes of the real server pass', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'soak-test-'));
  const { NODE_TEST_CONTEXT, NODE_OPTIONS, ...env } = process.env;
  const said = await new Promise(done => execFile(process.execPath, ['--expose-gc', RUN, '--minutes', '5', '--out', out], { env }, (err, stdout, stderr) => done({ code: err?.code ?? 0, stdout, stderr })));
  assert.equal(said.code, 0, `${said.stdout}\n${said.stderr}`);
});
