import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Answer } from '../src/answer.ts';
import { createSimClock, type SimTime } from '../src/sim/clock.ts';
import { parseScenarioLocalMs } from '../src/sim/scenario-time.ts';

const OFFSETS: ReadonlyMap<string, number> = new Map([
  ['Syria', 3],
  ['Caucasus', 4],
]);
const WALL0 = Date.UTC(2026, 10, 29, 19, 0, 0);
const HOUR = 3_600_000;
const L0440 = Date.UTC(2016, 5, 21, 4, 40, 0); // a Syria local wall-face, read as if UTC
const Z0440 = L0440 - 3 * HOUR;

// One time source the test moves by hand; the monotonic clock and the wall clock advance together.
function rig() {
  let mono = 1_000;
  let wall = WALL0;
  const clock = createSimClock({ offsets: () => OFFSETS, monoNow: () => mono, wallNow: () => wall });
  const advance = (ms: number): void => {
    mono += ms;
    wall += ms;
  };
  return { clock, advance, wall: () => wall };
}

function value(answer: Answer<SimTime>): SimTime {
  if (answer.state !== 'OK') assert.fail(`expected OK, got ${JSON.stringify(answer)}`);
  return answer.value;
}

function running(): ReturnType<typeof rig> {
  const r = rig();
  r.clock.setLink(true);
  r.clock.setTheater('Syria');
  assert.equal(r.clock.sample('2016-06-21T04:40:00'), true);
  return r;
}

test('parseScenarioLocalMs reads the calendar fields and ignores the suffix', () => {
  const expected = Date.UTC(2016, 5, 21, 5, 40, 7);
  assert.equal(parseScenarioLocalMs('2016-06-21T05:40:07Z'), expected);
  assert.equal(parseScenarioLocalMs('2016-06-21T05:40:07+00:00'), expected);
  assert.equal(parseScenarioLocalMs('2016-06-21T05:40:07'), expected);
  assert.equal(parseScenarioLocalMs('2016-06-21T05:40:07.5Z'), expected + 500);
  assert.equal(parseScenarioLocalMs('not a time'), null);
  assert.equal(parseScenarioLocalMs(''), null);
});

test('rule 1: link down with no sample is NONE NO_DCS', () => {
  const { clock } = rig();
  clock.setTheater('Syria');
  assert.deepEqual(clock.answer(), { state: 'NONE', reason: 'NO_DCS' });
  assert.equal(clock.zuluNow(), null);
});

test('rule 1: link down and the sample older than staleMs is NONE NO_DCS', () => {
  const { clock, advance } = running();
  advance(5_000);
  clock.setLink(false);
  advance(25_000);
  assert.equal(value(clock.answer()).zuluMs, Z0440 + 30_000, 'runs on up to staleMs');
  advance(1);
  assert.deepEqual(clock.answer(), { state: 'NONE', reason: 'NO_DCS' });
});

test('rule 2: no theater read yet, or no sample, is NONE NO_SAMPLE', () => {
  const { clock } = rig();
  clock.setLink(true);
  assert.deepEqual(clock.answer(), { state: 'NONE', reason: 'NO_SAMPLE' });
  clock.setTheater('Syria');
  assert.deepEqual(clock.answer(), { state: 'NONE', reason: 'NO_SAMPLE' });
  clock.sample('2016-06-21T04:40:00');
  clock.setTheater(null);
  assert.deepEqual(clock.answer(), { state: 'NONE', reason: 'NO_SAMPLE' });
});

test('rule 3: a theater not in the offsets is NONE UNKNOWN_THEATER, never Zulu with offset 0', () => {
  const { clock } = rig();
  clock.setLink(true);
  clock.setTheater('SomeNewMap');
  clock.sample('2016-06-21T04:40:00');
  assert.deepEqual(clock.answer(), { state: 'NONE', reason: 'UNKNOWN_THEATER' });
  assert.equal(clock.zuluNow(), null);
});

test('rule 4: link up and the sample older than holdAfterMs is PAUSED at sample + holdAfterMs', () => {
  const { clock, advance } = running();
  advance(12_001);
  const paused = value(clock.answer());
  assert.equal(paused.state, 'PAUSED');
  assert.equal(paused.zuluMs, Z0440 + 12_000);
  assert.equal(paused.localMs, L0440 + 12_000);
  advance(9 * 60_000);
  assert.equal(value(clock.answer()).zuluMs, Z0440 + 12_000, 'a paused game clock does not move');
});

test('rule 5: otherwise RUNNING, advanced by monotonic elapsed time, asOf from the wall clock', () => {
  let mono = 0;
  let wall = WALL0;
  const clock = createSimClock({ offsets: () => OFFSETS, monoNow: () => mono, wallNow: () => wall });
  clock.setLink(true);
  clock.setTheater('Syria');
  clock.sample('2016-06-21T04:40:00');
  mono += 4_000;
  wall += 3_600_000; // a wall-clock jump (NTP, a manual set) moves nothing
  const answer = clock.answer();
  assert.deepEqual(answer, {
    state: 'OK',
    value: { zuluMs: Z0440 + 4_000, localMs: L0440 + 4_000, theater: 'Syria', state: 'RUNNING' },
    asOf: new Date(wall).toISOString(),
  });
  assert.equal(clock.zuluNow(), Z0440 + 4_000);
});

test('Syria 2016-06-21T05:40:00 is 02:40Z', () => {
  const { clock } = rig();
  clock.setLink(true);
  clock.setTheater('Syria');
  clock.sample('2016-06-21T05:40:00');
  const time = value(clock.answer());
  assert.equal(time.zuluMs, Date.UTC(2016, 5, 21, 2, 40, 0));
  assert.equal(time.localMs, Date.UTC(2016, 5, 21, 5, 40, 0));
  assert.equal(time.theater, 'Syria');
});

test('a 20 s pause holds at sample + 12 s and never steps back across the unpause sample', () => {
  const { clock, advance } = running();
  let last = -Infinity;
  for (let t = 0; t < 20_000; t += 500) {
    const zulu = clock.zuluNow();
    assert.ok(zulu !== null && zulu >= last, `no step back at ${String(t)} ms`);
    last = zulu;
    advance(500);
  }
  const held = value(clock.answer());
  assert.equal(held.state, 'PAUSED');
  assert.equal(held.zuluMs, Z0440 + 12_000, 'held where it had got to');
  // The unpause: the queued answers say the paused time (the game ran 1 s before it stopped).
  clock.sample('2016-06-21T04:40:01');
  const after = value(clock.answer());
  assert.equal(after.state, 'RUNNING');
  assert.equal(after.zuluMs, Z0440 + 1_000, 'the new sample is the time, not the held one');
  assert.ok(held.zuluMs - after.zuluMs <= 12_000, 'the step back on the unpause is at most holdAfterMs');
});

test('an unreadable sample leaves the previous one standing', () => {
  const { clock, advance } = running();
  advance(2_000);
  assert.equal(clock.sample('garbage'), false);
  assert.equal(value(clock.answer()).zuluMs, Z0440 + 2_000);
});

test('forget drops the sample, and coming up after being down forgets it', () => {
  const { clock, advance } = running();
  clock.forget();
  assert.deepEqual(clock.answer(), { state: 'NONE', reason: 'NO_SAMPLE' });
  clock.sample('2016-06-21T04:40:00');
  clock.setLink(false);
  advance(1_000);
  assert.equal(value(clock.answer()).zuluMs, Z0440 + 1_000, 'link down within staleMs runs on');
  clock.setLink(true);
  assert.deepEqual(clock.answer(), { state: 'NONE', reason: 'NO_SAMPLE' });
});

test('setLink(true) while already up keeps the sample', () => {
  const { clock } = running();
  clock.setLink(true);
  assert.equal(value(clock.answer()).zuluMs, Z0440);
});

test('the answer is in whole milliseconds even when the monotonic clock has fractions', () => {
  let mono = 0.25;
  const clock = createSimClock({ offsets: () => new Map([['Syria', 3]]), monoNow: () => mono, wallNow: () => 0 });
  clock.setLink(true);
  clock.setTheater('Syria');
  clock.sample('2016-06-21T05:40:00');
  mono = 1000.7;
  const a = clock.answer();
  assert.ok(a.state === 'OK' && Number.isInteger(a.value.zuluMs) && Number.isInteger(a.value.localMs));
});

test('an offset change takes effect at the next answer (the provider is read each time)', () => {
  let offsets: ReadonlyMap<string, number> = new Map([['Syria', 3]]);
  const clock = createSimClock({ offsets: () => offsets, monoNow: () => 0, wallNow: () => WALL0 });
  clock.setLink(true);
  clock.setTheater('Syria');
  clock.sample('2016-06-21T04:40:00');
  assert.equal(value(clock.answer()).zuluMs, Z0440);
  offsets = new Map([['Syria', 2]]);
  const after = value(clock.answer());
  assert.equal(after.localMs, L0440, 'local time is what DCS says');
  assert.equal(after.zuluMs, L0440 - 2 * HOUR);
  offsets = new Map();
  assert.deepEqual(clock.answer(), { state: 'NONE', reason: 'UNKNOWN_THEATER' });
});
