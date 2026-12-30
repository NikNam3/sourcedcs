// The rescue helicopter from the deck to the deck in a fake DCS (src/flight-runtime/ships/rescue/, ADR 0230).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rescueKit, SHIP, MIN } from './helpers/rescue-kit.mjs';

const isUp = (k) => k.sky.it !== null && k.sky.it.phase === 'AIR';

test('up before the window from its spot for a launch, on its station while it runs, down and off the deck after it; it is 612', async () => {
  const k = rescueKit().start();
  await k.min(2);
  assert.equal(k.cold('612').state, 'HANGAR');
  const id = k.plan('LAUNCH', 50);
  await k.min(12);
  assert.equal(k.sky.it, null, 'not before it is time');
  await k.until(() => k.sky.it !== null, 8);
  await k.sec(5);
  assert.deepEqual(k.sky.it.at, [-94.8, 32.2]);
  const [here] = k.deckUnits.deckUnitsOf(SHIP).here;
  assert.deepEqual([here.unit, here.type], [k.sky.it.unit, 'SH-60B']);
  assert.ok(Math.abs(here.f + 94.8) < 12 && Math.abs(here.r - 32.2) < 12);
  assert.deepEqual([k.cold('612').state, k.cold('612').unit], ['OUT', k.sky.it.unit]);
  await k.until(() => isUp(k), 3);
  assert.ok(k.window(id).startAt - k.t.now > 28 * MIN, 'gone before players appear there');
  await k.until(() => k.window(id).state === 'OPEN', 45);
  await k.until(() => {
    const { aheadNm, rightNm } = k.fromShip();
    assert.ok(rightNm > 0.6 && Math.hypot(aheadNm, rightNm) < 3.5, `${aheadNm} / ${rightNm}`);
    return !['OPEN', 'CLOSING'].includes(k.window(id).state);
  }, 40);
  assert.ok(k.asked('route') < 20, `${k.asked('route')} orders`);
  await k.until(() => k.sky.it?.phase === 'LANDED', 20);
  await k.until(() => k.sky.it === null, 3);
  await k.sec(40);
  assert.equal(k.cold('612').state, 'HANGAR');
  assert.equal(k.asked('spawn'), 1);
});

test('on the wrong spot it is taken away at once, and not tried again and again', async () => {
  const k = rescueKit().start();
  k.sky.obeys = false;
  await k.min(1);
  k.plan('LAUNCH', 34);
  await k.until(() => k.sky.it !== null, 3);
  await k.until(() => k.sky.it === null, 1);
  assert.ok(k.said('WRONG_SPOT'));
  await k.min(10);
  assert.ok(k.asked('spawn') <= 5, `${k.asked('spawn')} times`);
});

test('one that does not leave is taken away; none is on deck when the window opens', async () => {
  const k = rescueKit().start();
  k.sky.leaves = false;
  await k.min(1);
  const id = k.plan('LAUNCH', 34);
  await k.until(() => k.sky.it !== null, 3);
  await k.until(() => k.sky.it === null, 9);
  assert.ok(k.said('DID_NOT_LEAVE'));
  await k.until(() => k.window(id).state === 'OPEN', 50);
  await k.min(1);
  assert.equal(k.sky.it, null);
  await k.min(5);
  assert.equal(k.sky.it, null, 'nor put there while it runs');
});

test('after a restart the one in the air flies on; no second one', async () => {
  const k = rescueKit().start();
  await k.min(1);
  k.plan('LAUNCH', 34);
  await k.until(() => isUp(k), 6);
  await k.min(5);
  const [it, spawns, routes] = [k.sky.it, k.asked('spawn'), k.asked('route')];
  k.start();
  await k.min(3);
  assert.equal(k.sky.it, it);
  assert.equal(k.asked('spawn'), spawns);
  assert.ok(k.asked('route') > routes, 'it has a way again');
  assert.equal(k.asked('remove'), 0);
});

test('it waits for a player to leave its spot; and without `orders` DCS is asked nothing', async () => {
  const k = rescueKit().start();
  k.stand(71, -90, 34);
  await k.min(1);
  k.plan('LAUNCH', 34);
  await k.min(4);
  assert.equal(k.asked('shut') + k.asked('spawn'), 0);
  assert.ok(k.said('SPOT_TAKEN'));
  k.leave(71); // his jet stays there cold, and is towed away first
  await k.until(() => k.sky.it !== null, 15);

  const off = rescueKit({ rescue: { orders: false } }).start();
  off.plan('LAUNCH', 30);
  await off.min(10);
  assert.deepEqual(off.sky.asked, []);
  assert.deepEqual(off.rescue.onDeck(SHIP), []);
});
