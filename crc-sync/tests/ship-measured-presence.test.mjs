// A unit that is gone from DCS, and a picture that is only not there (src/ship/measured/presence.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { createPresence } = createRequire(import.meta.url)('../src/ship/measured/presence.js');

/** Notes `seconds` passes of these ids, from `t`. */
const pass = (p, t, seconds, ids, clears = 0) => { for (let i = 0; i < seconds; i++) p.note({ clears, ids, at: (t + i) * 1000 }); return t + seconds; };

test('sunk: seen, then away for 30 s while the others are there', () => {
  const p = createPresence();
  let t = pass(p, 0, 40, [1, 2]);
  t = pass(p, t, 29, [2]);
  assert.equal(p.isMissing(1), false);
  pass(p, t, 3, [2]);
  assert.deepEqual([p.isMissing(1), p.isMissing(2), p.wasSeen(1), p.wasSeen(9)], [true, false, true, false]);
});

test('the link drops: the units leave one after the other, and nobody is missing', () => {
  const p = createPresence();
  let t = pass(p, 0, 40, [1, 2]);
  t = pass(p, t, 4, [2]);
  t = pass(p, t, 600, []);
  assert.deepEqual([p.isMissing(1), p.isMissing(2)], [false, false]);
  t = pass(p, t, 20, [2]);        // it comes back, filling
  assert.equal(p.isMissing(1), false);
  pass(p, t, 20, [2]);
  assert.equal(p.isMissing(1), true, 'the others have been back 30 s');
});

test('a cleared picture starts again; what it never showed is missing once it has filled', () => {
  const p = createPresence();
  let t = pass(p, 0, 40, [1, 2]);
  t = pass(p, t, 20, [2], 1);
  assert.deepEqual([p.isMissing(1), p.wasSeen(1)], [false, false]);
  pass(p, t, 20, [2], 1);
  assert.deepEqual([p.isMissing(1), p.wasSeen(1)], [true, false]);
});
