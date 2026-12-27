// The arithmetic of a ship's launch and recovery windows (carrier backend 1, Task 4; state page machine W).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { place } = require('../src/flight/ship/windows.js');

const MIN = 60_000;
const T = (h, m) => (h * 60 + m) * MIN;
const W = (n, kind, startAt, minutes, state = 'PLANNED', event = null) => deepFreeze({ id: `W${n}`, kind, event, startAt, minutes,
  openedAt: state === 'OPEN' ? startAt : null, state });
const hhmm = (ms) => `${Math.floor(ms / MIN / 60)}${String(Math.floor(ms / MIN) % 60).padStart(2, '0')}`;
const at = (list) => list && list.map(w => `${w.id} ${hhmm(w.startAt)}`);
const early = T(13, 0);

test('a free place is taken as asked', () => assert.deepEqual(at(place([], W(1, 'LAUNCH', T(14, 0), 15), early)), ['W1 1400']));
test('the past is now', () => assert.deepEqual(at(place([], W(1, 'LAUNCH', T(12, 0), 15), early)), ['W1 1300']));
test('one that starts in or with an earlier one goes behind it, five minutes between', () => {
  assert.deepEqual(at(place([W(1, 'LAUNCH', T(14, 0), 15)], W(2, 'RECOVERY', T(14, 10), 20), early)), ['W1 1400', 'W2 1420']);
  assert.deepEqual(at(place([W(1, 'LAUNCH', T(14, 0), 15)], W(2, 'RECOVERY', T(14, 0), 20), early)), ['W1 1400', 'W2 1420']);
  assert.deepEqual(at(place([W(1, 'LAUNCH', T(14, 0), 15)], W(2, 'RECOVERY', T(14, 17), 20), early)), ['W1 1400', 'W2 1420']);
});
test('a longer window pushes the planned ones back, one after the other', () =>
  assert.deepEqual(at(place([W(2, 'RECOVERY', T(14, 20), 20), W(3, 'LAUNCH', T(14, 45), 15)], W(1, 'LAUNCH', T(14, 0), 30), early)),
    ['W1 1400', 'W2 1435', 'W3 1500']));
test('a window with room behind it pushes nobody', () =>
  assert.deepEqual(at(place([W(2, 'RECOVERY', T(15, 0), 20)], W(1, 'LAUNCH', T(14, 0), 30), early)), ['W1 1400', 'W2 1500']));
test('an event lands after it has launched, whichever is entered last', () => {
  assert.deepEqual(at(place([W(1, 'LAUNCH', T(15, 0), 15, 'PLANNED', 3)], W(2, 'RECOVERY', T(14, 0), 20, 'PLANNED', 3), early)), ['W1 1500', 'W2 1520']);
  assert.deepEqual(at(place([W(2, 'RECOVERY', T(14, 0), 20, 'PLANNED', 3)], W(1, 'LAUNCH', T(15, 0), 15, 'PLANNED', 3), early)), ['W1 1500', 'W2 1520']);
  assert.deepEqual(at(place([W(1, 'LAUNCH', T(15, 0), 15, 'PLANNED', 4)], W(2, 'RECOVERY', T(14, 0), 20, 'PLANNED', 3), early)), ['W2 1400', 'W1 1500']);
});
test('a locked window is never pushed by a plan', () => {
  const locked = W(2, 'RECOVERY', T(14, 20), 20, 'LOCKED');
  assert.deepEqual(at(place([locked], W(1, 'LAUNCH', T(14, 0), 30), early)), ['W2 1420', 'W1 1445']);
  assert.deepEqual(at(place([locked], W(1, 'LAUNCH', T(14, 0), 15), early)), ['W1 1400', 'W2 1420']);
  assert.equal(place([locked], W(1, 'LAUNCH', T(14, 0), 30, 'OPEN'), T(14, 5)), null, 'an open one has no other place');
});
test('a locked window made longer keeps its start, or has no room', () => {
  const now = T(14, 5);
  const locked = W(1, 'RECOVERY', T(14, 20), 20, 'LOCKED');
  const next = W(2, 'RECOVERY', T(14, 45), 20, 'LOCKED');
  assert.equal(place([locked, next], { ...locked, minutes: 30 }, now), null);
  assert.deepEqual(at(place([locked, W(2, 'LAUNCH', T(14, 45), 20)], { ...locked, minutes: 30 }, now)), ['W1 1420', 'W2 1455']);
});
test('what really happens pushes a locked one too (a window that opens late)', () => {
  const late = { ...W(1, 'LAUNCH', T(14, 0), 15), state: 'OPEN', openedAt: T(14, 8) };
  assert.deepEqual(at(place([W(2, 'RECOVERY', T(14, 20), 20, 'LOCKED')], late, T(14, 8), { pushesLocked: true })), ['W1 1400', 'W2 1428']);
});
test('windows that are over are in nobody\'s way, and stay in the list', () =>
  assert.deepEqual(at(place([W(1, 'LAUNCH', T(14, 0), 60, 'CANCELLED')], W(2, 'LAUNCH', T(14, 0), 15), early)), ['W1 1400', 'W2 1400']));
