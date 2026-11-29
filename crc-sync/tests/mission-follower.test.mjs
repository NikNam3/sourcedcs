// The sim.mission follower (src/sim/mission-follower.js): every stream cue reads the answer again, one read at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crcLog from '../src/log.js';

const { followMission } = await import('../src/sim/mission-follower.js');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

function fakeSot() {
  const f = { topics: null, handlers: null, closed: false, gets: 0, pending: [] };
  f.sot = {
    get: (domain, item) => { f.gets++; assert.deepEqual([domain, item], ['sim', 'mission']); return new Promise((resolve) => f.pending.push(resolve)); },
    subscribe: (topics, handlers) => { f.topics = topics; f.handlers = handlers; return { close: () => { f.closed = true; } }; },
  };
  return f;
}

test('onChange, onResync and onState(live) each read sim.mission and apply it', async () => {
  const f = fakeSot();
  const applied = [];
  const follower = followMission({ sot: f.sot, session: { apply: (k) => applied.push(k) } });
  assert.deepEqual(f.topics, ['sim.mission']);
  f.handlers.onState('reconnecting');
  assert.equal(f.gets, 0, 'only live is a cue');
  f.handlers.onState('live');
  await settle();
  f.pending.shift()({ state: 'OK', value: { id: 'a' } });
  await settle();
  f.handlers.onChange({ topic: 'sim.mission', seq: 2, payload: {} });
  await settle();
  f.pending.shift()({ state: 'OK', value: { id: 'b' } });
  await settle();
  f.handlers.onResync('sim.mission');
  await settle();
  f.pending.shift()({ state: 'NONE', reason: 'NO_MISSION' });
  await settle();
  assert.deepEqual(applied.map(k => (k.value ? k.value.id : k.reason)), ['a', 'b', 'NO_MISSION']);
  follower.stop();
  assert.equal(f.closed, true);
});

test('one read at a time: cues during a read give one more read, not one each', async () => {
  const f = fakeSot();
  const applied = [];
  followMission({ sot: f.sot, session: { apply: (k) => applied.push(k.value.id) } });
  f.handlers.onChange({});
  await settle();
  f.handlers.onChange({});
  f.handlers.onChange({});
  f.handlers.onResync('sim.mission');
  await settle();
  assert.equal(f.gets, 1, 'no second read while the first runs');
  f.pending.shift()({ state: 'OK', value: { id: 'a' } });
  await settle();
  assert.equal(f.gets, 2, 'one read for the cues that came meanwhile');
  f.pending.shift()({ state: 'OK', value: { id: 'b' } });
  await settle();
  assert.equal(f.gets, 2);
  assert.deepEqual(applied, ['a', 'b']);
});

test('a read that fails is logged and the next cue reads again; after stop nothing is applied', async (t) => {
  const cap = crcLog.capture(); t.after(() => cap.stop());
  let fail = true;
  const applied = [];
  let handlers;
  const sot = {
    get: async () => { if (fail) throw new Error('down'); return { state: 'OK', value: { id: 'x' } }; },
    subscribe: (_t, h) => { handlers = h; return { close() {} }; },
  };
  const follower = followMission({ sot, session: { apply: (k) => applied.push(k) } });
  handlers.onChange({});
  await settle();
  assert.equal(applied.length, 0);
  assert.equal(cap.records.filter(r => r.level === 'error').length, 1);
  fail = false;
  handlers.onChange({});
  await settle();
  assert.equal(applied.length, 1);
  follower.stop();
  handlers.onChange({});
  await settle();
  assert.equal(applied.length, 1);
});

test('with sot === null it does nothing', () => {
  const follower = followMission({ sot: null, session: { apply: () => { throw new Error('never'); } } });
  follower.stop();
});
