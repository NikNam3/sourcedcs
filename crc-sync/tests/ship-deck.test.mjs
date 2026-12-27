// The landing area and the catapults, each with its own state (carrier backend 1, Task 6; state page machines D and Y; CV
// NATOPS 5.2, 6.5; the human, 2026-12-26: catapults 1 and 2 launch while others land).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shipKit, twoShips, cat, SHIP } from './helpers/ship-kit.mjs';

const MIN = 60_000;
const PRIFLY = 'CV_PRIFLY';
const deck = (k) => [k.fact(SHIP, 'landingArea').state, ...[1, 2, 3, 4].map(n => k.fact(cat(n), 'catapult').state[0])].join(' ');
const area = (k, kind, args) => k.as(PRIFLY, SHIP, 'landingArea', kind, args);
const launch = (k, n) => k.as(PRIFLY, cat(n), 'catapult', 'launch');

function open(kind, more = {}) {
  const k = shipKit({ now: 100 * MIN, ...more });
  k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind });
  k.event(SHIP, 'airPlan', 'open', { window: 'W1' });
  return k;
}
function ready(kind = 'RECOVERY') {
  const k = open(kind);
  area(k, 'prepare'); area(k, 'ready');
  return k;
}

test('a launch: all four, and no landing', () => {
  const k = open('LAUNCH');
  for (const n of [1, 2, 3, 4]) assert.ok(launch(k, n).item);
  assert.equal(deck(k), 'CLOSED L L L L');
  assert.equal(area(k, 'prepare').refusal, 'NO_WINDOW_OPEN');
  assert.equal(area(k, 'ready').refusal, 'BAD_TRANSITION');
  assert.equal(launch(k, 1).refusal, 'BAD_TRANSITION');
  assert.ok(k.as(PRIFLY, cat(1), 'catapult', 'secure').item);
  assert.equal(deck(k), 'CLOSED S L L L');
});

test('both at once: 1 and 2 launch, 3 and 4 do not', () => {
  const k = ready('BOTH');
  assert.ok(launch(k, 1).item);
  assert.ok(launch(k, 2).item);
  assert.equal(launch(k, 3).refusal, 'LANDING_AREA_IN_USE');
  assert.equal(deck(k), 'READY L L S S');
  area(k, 'foul', { minutes: 5 });
  assert.equal(launch(k, 4).refusal, 'LANDING_AREA_IN_USE', 'also while it is foul');
});

test('a recovery launches nobody; without a window nothing opens', () => {
  assert.equal(launch(ready(), 1).refusal, 'NO_WINDOW_OPEN');
  const k = shipKit();
  assert.equal(launch(k, 1).refusal, 'NO_WINDOW_OPEN');
  assert.equal(area(k, 'prepare').refusal, 'NO_WINDOW_OPEN');
});

test('the landing area is prepared 20 minutes ahead, not 21, and is ready only once the window is open', () => {
  const k = shipKit({ now: 0 });
  k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind: 'RECOVERY', startAt: 21 * MIN });
  assert.equal(area(k, 'prepare').refusal, 'NO_WINDOW_OPEN');
  k.at(MIN);
  assert.ok(area(k, 'prepare').item);
  assert.equal(area(k, 'ready').refusal, 'NO_WINDOW_OPEN');
});

for (const motion of [null, 'ON_THE_WAY', 'TURNING', 'STEADYING', 'LOST']) {
  test(`nothing opens while the ship is ${motion ?? 'not measured'}`, () => {
    const k = open('BOTH');
    area(k, 'prepare');
    k.setMotion(motion);
    assert.equal(launch(k, 1).refusal, 'SHIP_NOT_STEADY');
    assert.equal(area(k, 'ready').refusal, 'SHIP_NOT_STEADY');
  });
}

test('a landing makes it FOUL and clear makes it READY; a foul by hand stays', () => {
  const k = ready();
  k.event(SHIP, 'landingArea', 'landed'); assert.equal(deck(k), 'FOUL S S S S');
  k.event(SHIP, 'landingArea', 'cleared'); assert.equal(deck(k), 'READY S S S S');
  area(k, 'foul', { minutes: 5 });
  assert.deepEqual(k.fact(SHIP, 'landingArea').values, { why: 'HAND', until: 105 * MIN, minWindKt: 22 });
  assert.equal(k.event(SHIP, 'landingArea', 'cleared').refusal, 'BAD_TRANSITION');
  assert.ok(area(k, 'ready').item);
});

test('the last jets may still land while the window closes, nobody new launches', () => {
  const k = ready('BOTH');
  k.event(SHIP, 'airPlan', 'finish', { window: 'W1' });
  area(k, 'foul', { minutes: 2 });
  assert.ok(area(k, 'ready').item);
  assert.equal(launch(k, 1).refusal, 'NO_WINDOW_OPEN');
});

test('the wind down the landing area, in any state', () => {
  const k = ready();
  assert.ok(area(k, 'minWind', { kt: 25 }).item);
  assert.deepEqual([deck(k), k.fact(SHIP, 'landingArea').values.minWindKt], ['READY S S S S', 25]);
  for (const kt of [14, 31, 22.5]) assert.equal(area(k, 'minWind', { kt }).refusal, 'BAD_ARGS');
});

test('only the Air Boss, only of this ship', () => {
  const k = open('LAUNCH', { files: twoShips() });
  assert.equal(k.as('CV_BRIDGE', cat(1), 'catapult', 'launch').refusal, 'NOT_WRITER');
  assert.equal(k.as('CV_PRIFLY_71', cat(1), 'catapult', 'launch').refusal, 'NOT_WRITER');
  assert.equal(k.as('CV_PRIFLY_71', cat(1, 'CVN71'), 'catapult', 'launch').refusal, 'NO_WINDOW_OPEN', 'the other ship\'s window opens nothing here');
  assert.ok(launch(k, 1).item);
  assert.equal(k.fact(cat(1, 'CVN71'), 'catapult').state, 'SECURED');
});
