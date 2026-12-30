// When a ship's route is made again, who steers her, and what a restart keeps (src/flight-runtime/ships/steering/, ADR 0224).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { steerKit, SHIP, NOW, STEERING } from './helpers/ship-steer.mjs';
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

test('given back by hand while the deck is open, a little off the leg: back to its course, but straight on under a jet', async () => {
  for (const isHeld of [false, true]) {
    const k = await openRecovery(steerKit().start(), 40);
    const planned = k.route().legs[0].courseDeg;
    const course = (planned + 6) % 360;
    k.bridge('shipOrder', 'take', { courseDeg: course, confirmed: true });
    await k.min(3);
    if (isHeld) comeDown(k);
    k.bridge('shipOrder', 'release');
    await k.min(5, () => isHeld && assert.ok(degBetween(k.her().headingDeg, course) < 1.5, `${k.her().headingDeg} was ${course}`));
    if (!isHeld) assert.ok(degBetween(k.her().headingDeg, planned) < 2, `${k.her().headingDeg} was ${planned}`);
    assert.equal(k.fact('airPlan').values.windows[0].state, 'OPEN');
  }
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

test('taken off the wind in an open window and given back: she goes back into the wind, and MARSHAL is told no other bearing', async () => {
  const k = await openRecovery(steerKit().start(), 60);
  const course = k.her().headingDeg;
  k.bridge('shipOrder', 'take', { courseDeg: (course + 270) % 360, kt: 14, confirmed: true });
  await k.min(4);
  k.bridge('shipOrder', 'release');
  await k.min(20);
  assert.ok(degBetween(k.her().headingDeg, course) < 12, `${k.her().headingDeg} was ${course}`);
  assert.ok(['STEADY', 'STEADYING'].includes(k.ships.motionOf(SHIP).state));
});

test('a window longer than the leg can be: at its end she turns away and comes back on another leg', async () => {
  const k = await openRecovery(steerKit().start(), 20);
  k.bridge('airPlan', 'change', { window: 'W1', minutes: 120 });
  await k.sec(2);
  assert.ok(k.route().windows.W1.cutMin > 0);
  const ends = k.route().windows.W1.endAt;
  await k.min((ends - k.t.now) / MIN + 45);
  assert.equal(k.fact('airPlan').values.windows[0].state, 'OPEN');
  assert.equal(order(k).state, 'TRACK_CONTROL');
  assert.ok(['STEADY', 'STEADYING'].includes(k.ships.motionOf(SHIP).state), k.ships.motionOf(SHIP).state);
});

test('a jet that comes down before she is on the wind does not keep her from it', async () => {
  const k = steerKit().start();
  recovery(k, 30);
  await k.min(17);
  comeDown(k);
  await k.min(16);
  assert.equal(k.fact('airPlan').values.windows[0].state, 'OPEN');
});

test('the bearing locked before a recovery is the same after a course by hand', async () => {
  const k = steerKit().start();
  recovery(k, 40);
  await k.min(21);
  const locked = k.ships.finalBearingOf(SHIP);
  k.bridge('shipOrder', 'take', { courseDeg: 90, kt: 20 });
  await k.min(4);
  k.bridge('shipOrder', 'release');
  await k.sec(3);
  assert.ok(degBetween(k.ships.finalBearingOf(SHIP), locked) < 0.1, `${k.ships.finalBearingOf(SHIP)} was ${locked}`);
});

test('a route that runs out with nothing to make a new one of: no order, no fault', async () => {
  const k = steerKit().start();
  await k.sec(1);
  for (const [i, name] of Object.values(STEERING.escorts).entries()) k.dcs.add(name, { ...k.her(), lat: k.her().lat + 0.05 * (i + 1) });
  await k.sec(15);
  k.sea.ok = false;
  k.t.now = k.route().segments.at(-1).toAt - 230_000;
  await k.sec(120);
  const asked = k.dcs.asked.length;
  await k.sec(200);
  assert.ok(k.dcs.asked.length - asked <= 2, `${k.dcs.asked.length - asked}`);
});

test('a ship that does not sail the plan gives MARSHAL no bearing out of it, and is not taken by the system', async () => {
  for (const why of ['orders', 'group']) {
    const k = steerKit({ steering: { orders: why !== 'orders' } }).start();
    if (why === 'group') k.her().groupSize = 4;
    recovery(k, 25);
    await k.min(1);
    assert.equal(k.ships.finalBearingOf(SHIP), null, why);
    assert.equal(k.steering.viewOf(SHIP).isOrdered, false, why);
    assert.equal(k.route().legs.length, 1, 'the route is there to be seen');
  }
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

test('a start she cannot make becomes the first one she can, at once; one she can make stands', async () => {
  const k = steerKit().start(), first = () => k.fact('airPlan').values.windows[0];
  await k.min(1);
  recovery(k, 2);
  const asked = first().startAt;
  assert.equal(first().isNew, true);
  await k.sec(4);
  assert.ok(first().startAt >= asked + MIN, 'later than asked');
  assert.equal(first().isNew, undefined);
  assert.deepEqual([first().state, k.route().windows.W1.lateMin], ['LOCKED', 0], 'so it is not late, locked neither');
  assert.ok(first().startAt <= asked + 13 * MIN, 'nor by a whole circle');
  const far = k.t.now + 90 * MIN;
  k.bridge('airPlan', 'change', { window: 'W1', startAt: far });
  await k.sec(2);
  assert.deepEqual([first().startAt, first().isNew], [far, undefined]);
});

test('a mission begins: each escort gets the station nearest to it', async () => {
  const { nearestStations } = createRequire(import.meta.url)('../src/flight-runtime/ships/steering/nearest.js');
  const at = (lat, lon) => ({ lat, lon }), places = { A: at(35, 34), B: at(35, 35), C: at(36, 34) };
  const out = nearestStations({ A: at(35.9, 34), B: at(35.1, 34), C: at(35, 34.9) }, places, { A: [10, 1], B: [20, 2], C: [30, 3] });
  assert.deepEqual(out, { A: [30, 3], B: [10, 1], C: [20, 2] });
});
