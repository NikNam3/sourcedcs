// V26-PLAN-1 Task 2: beacon codes are drawn at random from the US-assignable discrete codes, never a US special code
// (src/efsp/us-special-codes.js), and a code released less than an hour ago waits while another is free.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { CodeAllocator, isAutoAssignable, isSynthetic, isValidCodeFormat } = await import('../src/efsp/code-allocator.js');
const { FlightDataStore } = await import('../src/efsp/flight-data-store.js');

// mulberry32: a seeded uniform [0, 1)
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const MIN = 60 * 1000;
const T0 = 1_782_000_000_000;
const clock = (t = T0) => ({ now: () => t });
const allCodes = () => Array.from({ length: 0o10000 }, (_, n) => n.toString(8).padStart(4, '0'));

test('isAutoAssignable: false for every US special code and range boundary, true just past them', () => {
  for (const c of ['0000', '1200', '1277', '4000', '4400', '4477', '5061', '5062', '7400', '7500', '7577', '7600', '7607',
    '7700', '7707', '7777', '0100', '0300', '1300', '4500', '7300']) {
    assert.equal(isAutoAssignable(c), false, c);
  }
  for (const c of ['1301', '4501', '7610', '7710', '1177', '4377', '5060', '5063', '7401', '0001']) {
    assert.equal(isAutoAssignable(c), true, c);
  }
  assert.equal(isAutoAssignable('6123'), false, 'the synthetic AI block');
  assert.equal(isAutoAssignable('8000'), false, 'not octal');
  assert.equal(isAutoAssignable(null), false);
});

test('every non-discrete xx00 code is excluded', () => {
  for (let hi = 0; hi < 0o100; hi++) {
    const c = hi.toString(8).padStart(2, '0') + '00';
    assert.equal(isAutoAssignable(c), false, c);
  }
});

test('allocate draws with the injected random: consecutive calls differ, the result is a code string', () => {
  const a = new CodeAllocator({ clock: clock() });
  const random = seeded(7);
  const first = a.allocate('f1', { random });
  const second = a.allocate('f2', { random });
  assert.equal(typeof first, 'string');
  assert.ok(isValidCodeFormat(first) && isValidCodeFormat(second));
  assert.notEqual(first, second);
  assert.equal(a.holderOf(first), 'f1');
  // the same seed gives the same draw
  assert.equal(new CodeAllocator({ clock: clock() }).allocate('x', { random: seeded(7) }), first);
  // it is not the old cursor's 0001, 0002
  const r0 = new CodeAllocator({ clock: clock() });
  assert.notDeepEqual([r0.allocate('a', { random: seeded(1) }), r0.allocate('b', { random: seeded(2) })], ['0001', '0002']);
});

test('allocate never draws an excluded code over 10 000 draws', () => {
  const a = new CodeAllocator({ clock: clock() });
  const random = seeded(42);
  let t = T0;
  for (let i = 0; i < 10_000; i++) {
    const code = a.allocate(`f${i}`, { random, now: t });
    assert.ok(code, `draw ${i} found no code`);
    assert.equal(isAutoAssignable(code), true, code);
    assert.equal(isSynthetic(code), false, code);
    a.release(code, t);
    t += 7 * 1000;
  }
});

test('a code released under 60 min ago is not drawn while another is free; it comes back after', () => {
  const eligible = allCodes().filter(isAutoAssignable);
  const a = new CodeAllocator({ clock: clock() });
  // take every eligible code but two
  eligible.slice(2).forEach((c, i) => a.reassign(`h${i}`, c, null));
  const [x, y] = eligible;
  a.reassign('fx', x, null);
  a.release(x, T0);
  // y is free and fresh, x is recent: every draw within the hour is y
  for (let s = 1; s <= 50; s++) {
    const b = new CodeAllocator({ clock: clock() });
    b.restore(a.snapshot());
    b.restoreRecentlyReleased(a.recentlyReleased);
    assert.equal(b.allocate('n', { random: seeded(s), now: T0 + 59 * MIN }), y);
  }
  // y taken too: the recent one is the fallback before null
  a.reassign('fy', y, null);
  assert.equal(a.allocate('n', { random: seeded(3), now: T0 + 10 * MIN }), x);
  // all taken: null
  assert.equal(a.allocate('m', { random: seeded(3), now: T0 + 10 * MIN }), null);
});

test('after 60 min a released code is fresh again and leaves the recent list', () => {
  const a = new CodeAllocator({ clock: clock() });
  const code = a.allocate('f1', { random: seeded(5) });
  a.release(code, T0);
  assert.deepEqual(a.recentlyReleased, [{ code, at: T0 }]);
  a.allocate('f2', { random: seeded(9), now: T0 + 61 * MIN });
  assert.equal(a.recentlyReleased.some((e) => e.code === code), false);
});

test('release defaults its time to the injected wall clock', () => {
  const a = new CodeAllocator({ clock: clock(T0 + 5) });
  const code = a.allocate('f1', { random: seeded(5) });
  a.release(code);
  assert.deepEqual(a.recentlyReleased, [{ code, at: T0 + 5 }]);
});

test('the snapshot carries recentlyReleased; an old snapshot with codeCursor loads and drops it on save', () => {
  const store = new FlightDataStore(new CodeAllocator({ clock: clock() }));
  const a = store.codeAllocator;
  const code = a.allocate('f1', { random: seeded(11) });
  a.release(code, T0);
  const snap = JSON.parse(JSON.stringify(store.snapshot()));
  assert.deepEqual(snap.recentlyReleased, [{ code, at: T0 }]);
  assert.equal('codeCursor' in snap, false);
  const restored = new FlightDataStore(new CodeAllocator({ clock: clock() }));
  restored.restore(snap);
  assert.deepEqual(restored.codeAllocator.recentlyReleased, [{ code, at: T0 }]);

  const old = new FlightDataStore(new CodeAllocator({ clock: clock() }));
  old.restore({ flightDataList: [], codes: [['1234', 'f9']], codeCursor: 17 });
  assert.equal(old.codeAllocator.holderOf('1234'), 'f9');
  const saved = old.snapshot();
  assert.equal('codeCursor' in saved, false);
  assert.deepEqual(saved.recentlyReleased, []);
});

test('the persisted shape accepts both the new key and an old codeCursor', async () => {
  const { checkPersistedShape } = await import('../src/efsp/stores.js');
  const body = (flightData) => ({ persistedWallAt: 0, boards: {}, flightData });
  assert.doesNotThrow(() => checkPersistedShape(body({ flightDataList: [], codes: [], recentlyReleased: [{ code: '1234', at: T0 }] }), 'x'));
  assert.doesNotThrow(() => checkPersistedShape(body({ flightDataList: [], codes: [], codeCursor: 3 }), 'x'));
  assert.throws(() => checkPersistedShape(body({ flightDataList: [], codes: [], recentlyReleased: [{ code: '1234', at: T0, junk: 1 }] }), 'x'));
});
