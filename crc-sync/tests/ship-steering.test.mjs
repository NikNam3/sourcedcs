// When a ship's route is made again, who steers her, and what a restart keeps (src/flight-runtime/ships/steering/, ADR 0224).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { steerKit, SHIP, NOW } from './helpers/ship-steer.mjs';
import { MIN, degBetween, bearingDeg } from './ship-route-kit.mjs';

const order = (k) => k.fact('shipOrder');
const fileOf = (k) => path.join(k.stateDir, 'ship-routes.json');
const recovery = (k, inMin, minutes = 20) => k.bridge('airPlan', 'add', { kind: 'RECOVERY', startAt: k.t.now + inMin * MIN, minutes });
/** A recovery that has been open for some minutes, the landing area ready. */
async function openRecovery(k, minutes = 20) {
  recovery(k, 30, minutes);
  await k.min(33);
  assert.equal(k.fact('airPlan').values.windows[0].state, 'OPEN');
  k.as('CV_PRIFLY', SHIP, 'landingArea', 'prepare');
  k.as('CV_PRIFLY', SHIP, 'landingArea', 'ready');
  return k;
}
/** A jet in the picture on its way down: it holds the ship. */
function comeDown(k) {
  const out = k.store.apply({ source: 'world', shipAircraft: { ship: SHIP, side: '405' } });
  const id = out.item.cause.subjectId;
  k.ok({ source: 'world', subjectId: id, fact: 'recovery', kind: 'seen', args: {} });
  return id;
}

test('a route is kept until something changes', async () => {
  const k = steerKit().start();
  await k.min(1);
  const first = k.route();
  await k.min(10);
  assert.equal(k.route(), first);
  recovery(k, 60);
  await k.sec(1);
  assert.notEqual(k.route(), first);
  assert.deepEqual(k.route().legs.map(l => l.windows), [['W1']]);
  const second = k.route();
  k.as('CV_PRIFLY', SHIP, 'landingArea', 'minWind', { kt: 25 });
  await k.sec(1);
  assert.notEqual(k.route(), second);
});

test('blown off her route she gets one from where she is, not one every second', async () => {
  const k = steerKit().start();
  await k.min(3);
  const first = k.route();
  k.her().lat += 0.02;
  await k.sec(2);
  const second = k.route();
  assert.notEqual(second, first);
  k.her().lat -= 0.02;
  await k.sec(5);
  assert.equal(k.route(), second);
});

test('unknown sea, wind or place: she keeps the route she has, and without one she gets no order', async () => {
  const blind = steerKit();
  blind.sea.ok = false;
  blind.start();
  await blind.min(1);
  assert.deepEqual([blind.route(), blind.dcs.asked.length, order(blind).state], [null, 0, 'TRACK_CONTROL']);
  blind.sea.ok = true;
  await blind.sec(12);
  assert.ok(blind.route() && blind.dcs.asked.length > 0);
  const had = blind.route();
  blind.sea.ok = false;
  blind.weather = null;
  recovery(blind, 40);
  await blind.min(1);
  assert.equal(blind.route(), had);
  assert.deepEqual(blind.logs, []);
});

test('a restart keeps the final bearing that was told, and the file goes with the mission', async () => {
  const k = steerKit().start();
  recovery(k, 25);
  await k.min(3);
  const told = k.route().legs[0].finalDeg;
  k.start();
  assert.equal(k.route().legs[0].finalDeg, told);
  await k.sec(3);
  assert.equal(k.route().legs[0].finalDeg, told);
  k.steering.reset();
  assert.equal(k.route(), null);
});

test('a restart while the deck is open, with and without the file: straight on', async () => {
  for (const lose of [false, true]) {
    const k = await openRecovery(steerKit().start());
    const course = k.her().headingDeg;
    if (lose) fs.rmSync(fileOf(k));
    k.start();
    await k.min(8, () => assert.ok(degBetween(k.her().headingDeg, course) < 1.5, `${lose} ${k.her().headingDeg} was ${course}`));
    assert.equal(k.route().legs[0].windows[0], 'W1');
  }
});

test('a file that cannot be used is no reason not to start', () => {
  const good = { v: 1, routes: { [SHIP]: { plannedAt: 1 } } };
  for (const text of ['{', '{"v":2,"routes":{}}', JSON.stringify(good), '{"v":1,"routes":{"CVN72":{"more":1}}}', 'null']) {
    const k = steerKit().start();
    fs.writeFileSync(fileOf(k), text);
    k.start();
    assert.equal(k.route(), null, text);
    assert.match(k.logs.at(-1)[1], /planned anew/);
  }
});

test('the clock jumps while the deck is open: straight on', async () => {
  const k = await openRecovery(steerKit().start(), 40);
  const course = k.her().headingDeg;
  k.t.now += 4 * MIN;
  await k.min(5, () => assert.ok(degBetween(k.her().headingDeg, course) < 1.5));
});

test('a jet on its way down holds her after the window is over, until it is down', async () => {
  const k = await openRecovery(steerKit().start(), 10);
  const course = k.her().headingDeg;
  const id = comeDown(k);
  await k.min(12, () => assert.ok(degBetween(k.her().headingDeg, course) < 1.5));
  assert.equal(k.fact('airPlan').values.windows[0].state, 'CLOSING');
  k.ok({ source: 'world', subjectId: id, fact: 'recovery', kind: 'over', args: {} });
  await k.min(12);
  assert.ok(degBetween(k.her().headingDeg, course) > 20, 'she turned');
});

test('by hand: course and speed as ordered; given back she goes on from there', async () => {
  const k = steerKit().start();
  await k.min(2);
  k.bridge('shipOrder', 'take', { courseDeg: 180, kt: 14 });
  await k.min(6);
  assert.ok(degBetween(k.her().headingDeg, 180) < 1 && Math.abs(k.her().kt - 14) < 0.5, `${k.her().headingDeg} ${k.her().kt}`);
  const view = k.steering.viewOf(SHIP);
  assert.deepEqual([view.legs, view.windows, k.steering.comingFinal(SHIP)], [[], {}, null]);
  assert.ok(view.edgeAt > k.t.now);
  k.bridge('shipOrder', 'release');
  await k.min(2);
  assert.equal(k.steering.viewOf(SHIP).edgeAt, null);
  assert.equal(k.route().trouble, null);
});

test('given back by hand while the deck is open, on a course a little off the planned one: straight on', async () => {
  const k = await openRecovery(steerKit().start(), 30);
  const course = (k.her().headingDeg + 6) % 360;
  k.bridge('shipOrder', 'take', { courseDeg: course, confirmed: true });
  await k.min(3);
  k.bridge('shipOrder', 'release');
  await k.min(5, () => assert.ok(degBetween(k.her().headingDeg, course) < 1.5, `${k.her().headingDeg} was ${course}`));
  assert.equal(k.fact('airPlan').values.windows[0].state, 'OPEN');
});

test('nobody at BRIDGE for five minutes with her on a course by hand: the planner takes her back; not a minute earlier, not with a jet coming', async () => {
  const k = steerKit().start();
  await k.min(1);
  k.bridge('shipOrder', 'take', { courseDeg: 90, kt: 10 });
  await k.min(7);
  assert.equal(order(k).state, 'MANUAL', 'somebody is there');
  k.staffed.clear();
  await k.min(4.5);
  assert.equal(order(k).state, 'MANUAL');
  const id = comeDown(k);
  await k.min(7);
  assert.equal(order(k).state, 'MANUAL', 'a jet is coming');
  k.ok({ source: 'world', subjectId: id, fact: 'recovery', kind: 'over', args: {} });
  await k.min(6);
  assert.equal(order(k).state, 'TRACK_CONTROL');
});

test('held by a jet at the edge of her sea: BRIDGE has her, with the reason; alone she turns back by herself', async () => {
  const k = steerKit({ at: { lat: 35.1, lon: 35.53, headingDeg: 90, kt: 20 } }).start();
  await k.sec(1);
  const id = comeDown(k);
  await k.sec(3);
  assert.deepEqual([order(k).state, order(k).values.why], ['MANUAL', 'EDGE']);
  assert.ok(degBetween(k.her().headingDeg, 90) < 5);
  k.staffed.clear();
  await k.min(2);
  assert.equal(order(k).state, 'MANUAL');
  k.ok({ source: 'world', subjectId: id, fact: 'recovery', kind: 'over', args: {} });
  await k.min(3);
  assert.equal(order(k).state, 'TRACK_CONTROL');
});

test('Marshal has the final bearing of the next recovery long before she is on the wind, and it is what she then sails', async () => {
  const k = steerKit().start();
  await k.min(1);
  assert.equal(k.ships.finalBearingOf(SHIP), null);
  k.bridge('airPlan', 'add', { kind: 'LAUNCH', startAt: k.t.now + 30 * MIN, minutes: 15 });
  recovery(k, 50);
  await k.sec(1);
  const told = k.ships.finalBearingOf(SHIP);
  assert.ok(Math.abs(told - (k.route().legs.find(l => l.lands).finalDeg - 5)) < 1e-6);
  await k.min(51);
  assert.equal(k.fact('airPlan').values.windows[1].state, 'OPEN');
  assert.ok(degBetween(k.ships.finalBearingOf(SHIP), told) < 1.5, `${k.ships.finalBearingOf(SHIP)} was ${told}`);
});
