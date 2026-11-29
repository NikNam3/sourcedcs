// The sim.time poll (src/sim/sim-time-poll.js) and the SOT client crc-sync builds (src/sot.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crcLog from '../src/log.js';

const { startSimTimePoll } = await import('../src/sim/sim-time-poll.js');
const { createSot } = await import('../src/sot.js');

const settle = () => new Promise((resolve) => setImmediate(resolve));

function fakes(answers) {
  const calls = [];
  const events = [];
  let i = 0;
  const sot = { get: async (domain, item) => { calls.push([domain, item]); return answers[Math.min(i++, answers.length - 1)]; } };
  const clock = { apply: (known) => events.push(['apply', known]) };
  const onApplied = (known) => events.push(['onApplied', known]);
  return { sot, clock, onApplied, calls, events };
}

test('one get(sim, time) per interval, each answer applied to the clock and then passed to onApplied', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const a1 = { state: 'NONE', reason: 'NO_DCS' };
  const a2 = { state: 'OK', asOf: 'x', value: { zuluMs: 1, localMs: 1, theater: 'Syria', state: 'RUNNING' } };
  const f = fakes([a1, a2]);
  const stop = startSimTimePoll({ sot: f.sot, clock: f.clock, onApplied: f.onApplied, intervalMs: 5000 });
  await settle();
  assert.deepEqual(f.calls, [['sim', 'time']], 'the first read does not wait an interval');
  t.mock.timers.tick(4999);
  await settle();
  assert.equal(f.calls.length, 1);
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(f.calls, [['sim', 'time'], ['sim', 'time']]);
  assert.deepEqual(f.events, [['apply', a1], ['onApplied', a1], ['apply', a2], ['onApplied', a2]]);
  stop();
  t.mock.timers.tick(20000);
  await settle();
  assert.equal(f.calls.length, 2, 'stop() ends the poll');
});

test('a read still running when the next interval comes is not doubled', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let release;
  let calls = 0;
  const sot = { get: () => { calls++; return new Promise((resolve) => { release = resolve; }); } };
  const applied = [];
  const stop = startSimTimePoll({ sot, clock: { apply: (k) => applied.push(k) }, onApplied: () => {}, intervalMs: 5000 });
  t.mock.timers.tick(15000);
  await settle();
  assert.equal(calls, 1);
  release({ state: 'NONE', reason: 'NO_SAMPLE' });
  await settle();
  assert.equal(applied.length, 1);
  t.mock.timers.tick(5000);
  await settle();
  assert.equal(calls, 2);
  stop();
});

test('a read that rejects applies NONE UNREACHABLE, so the clock still hears it', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const cap = crcLog.capture(); t.after(() => cap.stop());
  const events = [];
  const sot = { get: async () => { throw new Error('boom'); } };
  const stop = startSimTimePoll({ sot, clock: { apply: (k) => events.push(['apply', k]) }, onApplied: (k) => events.push(['onApplied', k]), intervalMs: 5000 });
  await settle();
  const none = { state: 'NONE', reason: 'UNREACHABLE' };
  assert.deepEqual(events, [['apply', none], ['onApplied', none]]);
  stop();
});

test('with sot === null, apply(null) is called once and nothing is polled', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const events = [];
  const stop = startSimTimePoll({ sot: null, clock: { apply: (k) => events.push(['apply', k]) }, onApplied: (k) => events.push(['onApplied', k]) });
  t.mock.timers.tick(60000);
  await settle();
  assert.deepEqual(events, [['apply', null], ['onApplied', null]]);
  stop();
});

test('createSot builds a client from CRCSYNC_SOT_URL and SOT_KEY_CRC_SYNC', () => {
  const seen = [];
  const client = { get: async () => null };
  const sot = createSot({ CRCSYNC_SOT_URL: 'http://sot:3100', SOT_KEY_CRC_SYNC: 'k' }, { createSotClient: (o) => { seen.push(o); return client; } });
  assert.equal(sot, client);
  assert.deepEqual(seen, [{ baseUrl: 'http://sot:3100', appKey: 'k' }]);
});

test('createSot without the URL or the key logs one warning and returns null', (t) => {
  const cap = crcLog.capture(); t.after(() => cap.stop());
  const never = () => { throw new Error('no client without config'); };
  assert.equal(createSot({ SOT_KEY_CRC_SYNC: 'k' }, { createSotClient: never }), null);
  assert.equal(cap.records.filter((r) => r.level === 'warn').length, 1);
  assert.equal(createSot({ CRCSYNC_SOT_URL: 'http://sot:3100', SOT_KEY_CRC_SYNC: '' }, { createSotClient: never }), null);
  assert.equal(cap.records.filter((r) => r.level === 'warn').length, 2);
});
