// The traffic's aircraft inside the DCS map (src/traffic/dcs-pilot.js, dcs-aircraft.js; docs/adr/0197) with a DCS that flies what it
// is told (helpers/dcs-kit.mjs). `run` itself fails on a second target and on a jump.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { MAP_EAST, MAP_WEST, WEST, dcsKit, nm } from './helpers/dcs-kit.mjs';

const require = createRequire(import.meta.url);
const { lookAhead } = require('../src/traffic/look-ahead.js');
const { spawnLua } = require('../src/traffic/dcs-lua.js');
const { overGround } = require('../src/wind.js');

const MINUTE = 60;
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} for ${b}`);

test('one track across both edges: in 5 NM inside, out at the edge, nothing left behind', async () => {
  const k = dcsKit();
  const id = k.fly();
  assert.ok(await k.run(10 * MINUTE, () => k.inDcs()));
  near((k.trackOf().lon - MAP_WEST) * 49.1, 5, 1, 'NM inside when it came');
  const code = k.record(id).beacon;
  assert.ok(await k.run(60 * MINUTE, () => !k.inDcs()));
  near(k.trackOf().lon, MAP_EAST, 0.02, 'where it left');
  assert.equal(k.record(id).bindings.track, 'sim:TEST1');
  assert.equal(k.trackOf().squawk, code);
  await k.run(2 * MINUTE);
  assert.ok(k.trackOf().lon > MAP_EAST + 0.2, 'crc-sync flies on');
  assert.deepEqual([k.orders('spawn'), k.dcs.aircraft.size], [1, 0]);
  assert.ok(k.dcs.asked.length <= 8, `few orders: ${k.dcs.asked.length}`);
});

test('along the edge: no going in and out', async () => {
  const k = dcsKit();
  const id = k.fly({ route: ['MIDAA'], at: { lat: 31, lon: 31.06 }, hdg: 0 });
  k.type(WEST, id, 'H360');
  await k.run(20 * MINUTE);
  assert.equal(k.orders('spawn'), 0, '3 NM inside is not in');
  k.type(WEST, id, 'H040');
  assert.ok(await k.run(10 * MINUTE, () => k.inDcs()));
  k.type(WEST, id, 'H350');
  assert.ok(await k.run(30 * MINUTE, () => !k.inDcs()));
  k.type(WEST, id, 'H010');
  await k.run(2 * MINUTE);
  assert.equal(k.orders('spawn'), 1);
});

test('a failed spawn: it stays simulated, is logged and tried again, each time later', async () => {
  for (const answers of ['no', 'lies', 'never']) {
    const k = dcsKit();
    k.link.answers = answers;
    k.fly();
    await k.run(12 * MINUTE);
    const failures = k.logs.filter(([m]) => m === 'a traffic flight did not appear in DCS').map(([, d]) => d.againInS);
    // While DCS answers nothing at all, not even the removal is certain: no second try before it is
    assert.ok(failures.length >= (answers === 'never' ? 1 : 2) && failures.length <= 4, `${answers}: ${failures}`);
    assert.ok(failures.every((s, i) => i === 0 || s > failures[i - 1]));
    assert.ok(k.trackOf().lon > MAP_WEST + 0.5, 'and flies on');
    k.link.answers = 'yes';
    assert.ok(await k.run(10 * MINUTE, () => k.inDcs()), answers);
    await k.run(MINUTE);
    assert.equal(k.dcs.aircraft.size, 1);
  }
});

test('a type or a number DCS cannot have is never sent', () => {
  assert.throws(() => spawnLua({ name: 'A', unitName: 'A-1', type: 'X', paint: 'P', fuelKg: NaN, gridHdg: 0, points: [{ lat: 1, lon: 1, altM: 1, kt: 1 }] }), /not a number/);
});

test('shot down: no target, the strip stays, no new aircraft, also after a restart', async () => {
  const k = dcsKit();
  const id = k.fly();
  await k.run(10 * MINUTE, () => k.inDcs());
  await k.run(MINUTE);
  k.ours.gone(k.dcs.kill('CRC-TEST1'));
  await k.run(1);
  assert.equal(k.trackOf(), null);
  await k.run(2 * MINUTE);
  assert.equal(k.record(id).life.state, 'ACTIVE');
  k.fleet.stop();

  const again = dcsKit({ dir: k.dir, now: k.t.now, wall: k.t.wall, dcs: k.dcs });
  await again.run(5 * MINUTE);
  assert.deepEqual([again.trackOf(), again.orders('spawn'), again.record(id).life.state], [null, 1, 'ACTIVE']);
  assert.equal(again.flight.commands.end({ hat: WEST, sessionHats: [WEST], subjectId: id }).ok, true);
  await again.run(6);
  assert.doesNotMatch(await import('node:fs').then(fs => fs.readFileSync(again.file, 'utf8')), /TEST1/);
});

test('gone with the mission, not shot down: it flies on simulated and comes back', async () => {
  for (const how of ['mission-load', 'link']) {
    const k = dcsKit();
    k.fly();
    await k.run(10 * MINUTE, () => k.inDcs());
    await k.run(MINUTE);
    k.ours.gone(k.dcs.kill('CRC-TEST1'));
    await k.run(5);
    if (how === 'link') k.link.up = false; else k.pilot.missionLoaded();
    await k.run(3, undefined, { jumps: true });
    assert.ok(k.trackOf(), how);
    k.link.up = true;
    assert.ok(await k.run(3 * MINUTE, () => k.inDcs()), how);
    await k.run(MINUTE);
    assert.equal(k.dcs.aircraft.size, 1);
  }
});

test('a restart in the middle of a swap in: DCS\'s aircraft is found by its name and goes on', async () => {
  const k = dcsKit();
  const id = k.fly();
  await k.run(10 * MINUTE, () => k.inDcs()); // made, not reported yet
  k.fleet.stop();
  const again = dcsKit({ dir: k.dir, now: k.t.now, wall: k.t.wall, dcs: k.dcs });
  await again.run(5 * MINUTE);
  assert.deepEqual([again.orders('spawn'), again.dcs.aircraft.size, again.record(id).life.state], [1, 1, 'ACTIVE']);
  assert.ok(nm(again.trackOf(), again.dcs.aircraft.get('CRC-TEST1')) < 0.01, 'the target is where DCS has it');
});

test('a restart in the middle of a swap out: what is left in DCS goes', async () => {
  const k = dcsKit();
  k.fly({ at: { lat: 35, lon: 33 } });
  await k.run(10 * MINUTE, () => k.inDcs());
  await k.run(60 * MINUTE, () => k.trackOf().lon > MAP_EAST - 0.01);
  k.link.answers = 'never';
  await k.run(20);
  k.fleet.stop();
  assert.equal(k.dcs.aircraft.size, 1, 'the order to remove it got lost');
  const again = dcsKit({ dir: k.dir, now: k.t.now, wall: k.t.wall, dcs: k.dcs });
  await again.run(MINUTE);
  assert.equal(again.dcs.aircraft.size, 0);
  assert.ok(again.trackOf().lon > MAP_EAST);
});

test('an aircraft in DCS without a strip goes; one of another crc-sync is DCS\'s like any other', async () => {
  const k = dcsKit();
  const id = k.fly();
  await k.run(10 * MINUTE, () => k.inDcs());
  await k.run(10);
  k.flight.commands.end({ hat: WEST, sessionHats: [WEST], subjectId: id });
  await k.run(3);
  assert.equal(k.dcs.aircraft.size, 0);
  await k.run(20);
  assert.equal(k.trackStore.getAll().length, 0);
  assert.equal(k.ours.takes({ id: 1, name: 'LOCAL-TEST1-1' }), false);
  assert.equal(k.ours.takes({ id: 1, name: null }), false);
  assert.equal(k.ours.gone(1), false);
});

test('a mission load with DCS flying on: the same aircraft goes on, nothing doubled', async () => {
  const k = dcsKit();
  k.fly();
  await k.run(10 * MINUTE, () => k.inDcs());
  await k.run(MINUTE);
  k.trackStore.clear();
  k.pilot.missionLoaded();
  await k.run(2 * MINUTE);
  assert.deepEqual([k.orders('spawn'), k.dcs.aircraft.size], [1, 1]);
});

test('the link down for minutes: it flies on, and goes on where DCS has it', async () => {
  const k = dcsKit();
  k.fly();
  await k.run(10 * MINUTE, () => k.inDcs());
  await k.run(MINUTE);
  k.link.up = false;
  await k.run(20, undefined, { jumps: true }); // it makes up for the silence once
  await k.run(4 * MINUTE);
  const there = k.dcs.aircraft.get('CRC-TEST1');
  assert.ok(nm(k.trackOf(), there) < 1.5, `${nm(k.trackOf(), there)} NM apart`);
  k.link.up = true;
  await k.run(MINUTE, undefined, { jumps: true });
  assert.deepEqual([k.orders('spawn'), k.dcs.aircraft.size], [1, 1]);
});

test('a strip changed just before and just after the swap: DCS flies the last word', async () => {
  const k = dcsKit();
  const id = k.fly();
  await k.run(10 * MINUTE, () => k.inDcs());
  k.type(WEST, id, 'H120'); // ordered with the old way, not reported yet
  await k.run(3 * MINUTE);
  near(k.trackOf().course, 120, 3, 'the course');
  k.type(WEST, id, 'H060');
  k.type(WEST, id, '330');
  await k.run(3 * MINUTE);
  near(k.trackOf().course, 60, 3, 'the course');
  near(k.trackOf().alt / 0.3048, 33000, 60, 'the level');
  assert.ok(k.orders('route') <= 4, `${k.orders('route')}`);
});

test('a heading in wind: the nose holds it, the wind drifts the aircraft, in and out of DCS alike', async () => {
  const wind = { eastKt: 0, northKt: -89 };
  const k = dcsKit({ wind });
  const id = k.fly({ at: { lat: 36.5, lon: 30.5 } });
  k.type(WEST, id, 'H090');
  await k.run(2 * MINUTE);
  const want = overGround(90, 450, wind);
  const drifts = (what) => { near(k.trackOf().heading, 90, 1.5, `${what}: the nose`); near(k.trackOf().course, want.deg, 1.5, `${what}: the course`); };
  drifts('simulated');
  assert.ok(await k.run(10 * MINUTE, () => k.inDcs()));
  await k.run(20 * MINUTE);
  assert.equal(k.inDcs(), true);
  drifts('in DCS');
});

test('a hold across the edge is flown by one of the two, not by turns', async () => {
  const k = dcsKit();
  const id = k.fly({ route: ['WESTB', 'EASTA'], at: { lat: 35, lon: 34 }, hdg: 270 });
  k.published.points = [...k.published.points, { name: 'EDGEE', lat: 35, lon: 31.05, boundary: false, entry: null, exit: null }];
  await k.run(20);
  const held = k.type(WEST, id, 'H EDGEE E 10NM EFC 1230');
  assert.equal(held.ok, true, JSON.stringify(held.refusal));
  await k.run(90 * MINUTE);
  assert.ok(k.orders('spawn') <= 1 && k.orders('remove') <= 1, JSON.stringify(k.dcs.asked.map(([w]) => w)));
  assert.ok(nm(k.trackOf(), { lat: 35, lon: 31.05 }) < 20);
});

test('the way DCS gets is the one crc-sync would fly: a point where a turn or a climb begins and ends, bounded in number', () => {
  const POINTS = { AAA: { lat: 35, lon: 32 }, BBB: { lat: 36, lon: 32 } };
  const env = { pointOf: (n) => POINTS[n] ?? null, magVarAt: () => 0 };
  const ac = { id: 'a', cruiseKt: 450, lat: 35, lon: 31.5, levelFt: 33000, hdg: 90, kt: 450, course: 90, groundKt: 450, flown: null };
  const facts = { lateral: { version: 1, state: 'ROUTE', values: { route: ['AAA', 'BBB'] } }, vertical: { values: { alt: 350 } } };
  const { points, untilS, over } = lookAhead(ac, facts, env);
  assert.ok(points[0].s >= 10 && points.length >= 6 && points.length <= 161, String(points.length));
  assert.equal(untilS, 20 * MINUTE);
  assert.deepEqual(over.map(o => o.flown.behind), [[], ['AAA'], ['AAA', 'BBB']]);
  points.forEach((p, i) => { if (i) assert.ok((p.levelFt - points[i - 1].levelFt) / (p.s - points[i - 1].s) * 60 <= 1000.1, 'no steeper than an airliner climbs'); });
  const hold = { lateral: { version: 1, state: 'HOLDING', values: { route: [], hold: { fix: 'AAA', dir: 'W', legNm: 10, legMin: null, turns: 'R' } } } };
  const laps = lookAhead(ac, hold, env);
  assert.ok(laps.points.length <= 161 && laps.untilS >= 12 * MINUTE, `${laps.points.length} for ${laps.untilS} s`);
});

test('the points of a turn stand evenly, about 8 seconds apart, also where a descent begins in it', () => {
  const env = { pointOf: () => ({ lat: 35, lon: 33 }), magVarAt: () => 0 };
  const ac = { id: 'a', cruiseKt: 250, lat: 35, lon: 32, levelFt: 8000, hdg: 270, kt: 250, course: 270, groundKt: 250, flown: null };
  for (const [alt, kt] of [[80, 250], [30, 250], [120, 250], [80, 450]]) {
    const { points } = lookAhead({ ...ac, kt, groundKt: kt, cruiseKt: kt }, { lateral: { version: 1, state: 'ROUTE', values: { route: ['AAA'] } }, vertical: { version: 1, values: { alt } } }, env);
    const inTurn = points.filter(p => p.s > 12 && p.s < 60);
    const gaps = inTurn.slice(1).map((p, i) => p.s - inTurn[i].s);
    assert.ok(gaps.length >= 4 && Math.max(...gaps) - Math.min(...gaps) < 1, `${alt}: ${gaps}`);
    assert.ok(gaps[0] > 6 && gaps[0] < 10, `${gaps[0]} s, at any speed`);
  }
});

test('a clearance limit alone sends DCS a new way: it holds there, and goes on when cleared on', async () => {
  const k = dcsKit();
  const id = k.fly();
  await k.run(10 * MINUTE, () => k.inDcs());
  const { route } = k.record(id).facts.lateral.values;
  const before = k.orders('route');
  k.type(WEST, id, `C ${route.at(-2)}`);
  await k.run(20);
  assert.equal(k.orders('route'), before + 1);
  k.type(WEST, id, `C ${route.at(-1)}`);
  await k.run(20);
  assert.equal(k.orders('route'), before + 2);
});
