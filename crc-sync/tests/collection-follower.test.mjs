// The SOT collection follower (src/sim/collection-follower.js): every stream cue reads the whole item again, one read at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { followCollection } = await import('../src/sim/collection-follower.js');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

function fakeSot() {
  const f = { topics: null, handlers: null, closed: false, gets: 0, pending: [] };
  f.sot = {
    get: (domain, item) => { f.gets++; assert.deepEqual([domain, item], ['flight-plans', 'dd1801']); return new Promise((resolve) => f.pending.push(resolve)); },
    subscribe: (topics, handlers) => { f.topics = topics; f.handlers = handlers; return { close: () => { f.closed = true; } }; },
  };
  return f;
}

const OK = (value) => ({ state: 'OK', value, asOf: '2026-11-30T12:00:00.000Z' });

test('a change gives one get, and its answer is kept and handed on', async () => {
  const f = fakeSot();
  const answers = [];
  const follower = followCollection({ sot: f.sot, domain: 'flight-plans', item: 'dd1801', onAnswer: (k) => answers.push(k) });
  assert.deepEqual(f.topics, ['flight-plans.dd1801']);
  assert.equal(follower.last(), null, 'nothing read yet');
  f.handlers.onChange({ topic: 'flight-plans.dd1801', seq: 1, payload: { op: 'add', id: 'p1' } });
  await settle();
  assert.equal(f.gets, 1);
  f.pending.shift()(OK([{ id: 'p1' }]));
  await settle();
  assert.deepEqual(follower.last(), OK([{ id: 'p1' }]));
  assert.deepEqual(answers, [OK([{ id: 'p1' }])]);
  assert.equal(f.gets, 1);
});

test('three changes during a get give one more get, not three', async () => {
  const f = fakeSot();
  const follower = followCollection({ sot: f.sot, domain: 'flight-plans', item: 'dd1801' });
  f.handlers.onChange({});
  await settle();
  f.handlers.onChange({});
  f.handlers.onChange({});
  f.handlers.onChange({});
  await settle();
  assert.equal(f.gets, 1, 'one get at a time');
  f.pending.shift()(OK([]));
  await settle();
  assert.equal(f.gets, 2, 'one re-get for the three');
  f.pending.shift()(OK([{ id: 'p2' }]));
  await settle();
  assert.equal(f.gets, 2);
  assert.deepEqual(follower.last().value, [{ id: 'p2' }]);
});

test('a resync and every stream state each give a get', async () => {
  const f = fakeSot();
  followCollection({ sot: f.sot, domain: 'flight-plans', item: 'dd1801' });
  f.handlers.onResync('flight-plans.dd1801');
  await settle();
  assert.equal(f.gets, 1);
  f.pending.shift()(OK([]));
  await settle();
  for (const [state, gets] of [['reconnecting', 2], ['refused', 3], ['live', 4]]) {
    f.handlers.onState(state);
    await settle();
    assert.equal(f.gets, gets, state);
    f.pending.shift()(OK([]));
    await settle();
  }
});

// Like sot-client's get: the SOT's answer while up; while down, the last OK marked old (NONE if there was none).
function sotLike() {
  const f = { up: true, value: [{ id: 'p1' }], lastOk: null, handlers: null };
  f.sot = {
    get: async () => {
      if (f.up) { f.lastOk = OK(f.value); return f.lastOk; }
      return f.lastOk ? { ...f.lastOk, old: true } : { state: 'NONE', reason: 'UNREACHABLE' };
    },
    subscribe: (topics, handlers) => { f.handlers = handlers; return { close() {} }; },
  };
  return f;
}

test('the stream going down marks the kept answer old; live again gives a fresh one', async () => {
  const f = sotLike();
  const follower = followCollection({ sot: f.sot, domain: 'flight-plans', item: 'dd1801' });
  f.handlers.onState('live');
  await settle();
  assert.equal(follower.last().old, undefined);
  f.up = false;
  f.handlers.onState('reconnecting');
  await settle();
  assert.equal(follower.last().old, true, 'served marked old through the outage');
  assert.deepEqual(follower.last().value, [{ id: 'p1' }]);
  f.up = true;
  f.value = [{ id: 'p2' }];
  f.handlers.onState('live');
  await settle();
  assert.equal(follower.last().old, undefined);
  assert.deepEqual(follower.last().value, [{ id: 'p2' }]);
});

test('down before any OK answer: the follower holds NONE, not nothing', async () => {
  const f = sotLike();
  f.up = false;
  const follower = followCollection({ sot: f.sot, domain: 'flight-plans', item: 'dd1801' });
  f.handlers.onState('refused', 401);
  await settle();
  assert.deepEqual(follower.last(), { state: 'NONE', reason: 'UNREACHABLE' });
});

test('a failed get keeps the last answer; a throwing onAnswer does not stop the follower', async () => {
  const f = fakeSot();
  let calls = 0;
  const follower = followCollection({ sot: f.sot, domain: 'flight-plans', item: 'dd1801', onAnswer: () => { calls++; throw new Error('consumer bug'); } });
  f.handlers.onChange({});
  await settle();
  f.pending.shift()(OK([{ id: 'p1' }]));
  await settle();
  f.sot.get = () => Promise.reject(new Error('down'));
  f.handlers.onChange({});
  await settle();
  assert.deepEqual(follower.last().value, [{ id: 'p1' }]);
  assert.equal(calls, 1);
});

test('stop closes the stream and an answer after it is not kept', async () => {
  const f = fakeSot();
  const follower = followCollection({ sot: f.sot, domain: 'flight-plans', item: 'dd1801' });
  f.handlers.onChange({});
  await settle();
  follower.stop();
  assert.equal(f.closed, true);
  f.pending.shift()(OK([{ id: 'late' }]));
  await settle();
  assert.equal(follower.last(), null);
});

test('with no SOT nothing is followed and last() is null', () => {
  const follower = followCollection({ sot: null, domain: 'flight-plans', item: 'dd1801', onAnswer: () => { throw new Error('never'); } });
  assert.equal(follower.last(), null);
  follower.stop();
});
