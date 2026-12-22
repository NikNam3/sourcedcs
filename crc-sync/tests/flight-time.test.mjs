// Typed times and @-words of the grammars (STATE-MODEL-PLAN-S1 questions.md Q5, Task 1 amendment; ADR 0079 "Entering
// times"): `hhmm` is the instant nearest ctx.now within [now - 12 h, now + 12 h), UTC, mission epoch ms; `@\d{3}` is an
// altitude in hundreds of feet, `@\d{4}` a time, anything else a fix (isFix, else UNKNOWN_FIX).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixtureLookups } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { hhmmToMs, atWord } = require('../src/flight/grammar/time.js');

const H = 3_600_000;
const M = 60_000;
const DAY = 24 * H;
const D = 20_000 * DAY;                  // 2024-10-04T00:00Z, a whole UTC day in epoch ms
const at = (h, m = 0, day = 0) => D + day * DAY + h * H + m * M;

test('hhmm on the same day', () => {
  assert.equal(hhmmToMs('1230', at(12)), at(12, 30));
  assert.equal(hhmmToMs('0900', at(12)), at(9));
  assert.equal(hhmmToMs('1200', at(12)), at(12));
});

test('hhmm across midnight, forward: 0010 typed at 2350 is tomorrow', () => {
  assert.equal(hhmmToMs('0010', at(23, 50)), at(0, 10, 1));
});

test('hhmm across midnight, backward: 2350 typed at 0010 is yesterday', () => {
  assert.equal(hhmmToMs('2350', at(0, 10)), at(23, 50, -1));
});

test('hhmm at the window edges: [now - 12 h, now + 12 h)', () => {
  assert.equal(hhmmToMs('0000', at(12)), at(0));          // exactly now - 12 h: in
  assert.equal(hhmmToMs('0001', at(12)), at(0, 1));
  assert.equal(hhmmToMs('2359', at(12)), at(23, 59));
  assert.equal(hhmmToMs('1800', at(6)), at(18, 0, -1));   // now + 12 h is out: yesterday's 1800 is now - 12 h, in
  assert.equal(hhmmToMs('1800', at(6, 1)), at(18));         // a minute later, today's 1800 is now + 11 h 59
});

test('hhmm before the epoch day boundary arithmetic (now not a whole day)', () => {
  assert.equal(hhmmToMs('0130', at(13, 45)), at(1, 30, 1));
  assert.equal(hhmmToMs('0130', at(13, 15)), at(1, 30));
});

test('hhmm refuses what is not a time', () => {
  for (const bad of ['2400', '1260', '123', '12345', 'ab12', '', null, 1230]) assert.equal(hhmmToMs(bad, at(12)), null, String(bad));
});

test('atWord: altitude, time, fix, unknown fix, malformed', () => {
  const l = fixtureLookups();
  const now = at(23, 50);
  assert.deepEqual(atWord('@120', l, now), { atAltFt: 12000 });
  assert.deepEqual(atWord('@005', l, now), { atAltFt: 500 });
  assert.deepEqual(atWord('@0010', l, now), { atTime: at(0, 10, 1) });
  assert.deepEqual(atWord('@TARSU', l, now), { atFix: 'TARSU' });
  assert.deepEqual(atWord('@NOWHERE', l, now), { refusal: 'UNKNOWN_FIX', detail: 'NOWHERE' });
  assert.deepEqual(atWord('@2500', l, now), { refusal: 'BAD_ARGS', detail: 'not a time: 2500' });
  assert.deepEqual(atWord('@', l, now), { refusal: 'BAD_ARGS', detail: 'nothing after @' });
  assert.deepEqual(atWord('TARSU', l, now), { refusal: 'BAD_ARGS', detail: 'not an @ word: TARSU' });
  assert.deepEqual(atWord('@12', l, now), { refusal: 'UNKNOWN_FIX', detail: '12' });
});
