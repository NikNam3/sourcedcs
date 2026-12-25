// What a simulated pilot cannot fly (src/traffic/limits.js): the aircraft stays as it is, once and for that instruction.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { follow } = require('../src/traffic/fly.js');
const { trueOfIndicated } = require('../src/airspeed.js');

const HILL = { lat: 38.05, lon: 30 }; // 3 NM north of the start
const ENV = { pointOf: () => null, magVarAt: () => 0, limitsOf: () => ({ minKt: 150, maxKt: 330, maxMach: 0.8 }),
  groundFt: (lat, lon) => (Math.hypot(lat - HILL.lat, lon - HILL.lon) < 0.012 ? 2040 : 100) };
const at = (levelFt, indicated) => ({ id: 1, flightId: 'f1', cruiseKt: 450, lat: 38, lon: 30, levelFt, hdg: 90, kt: trueOfIndicated(indicated, levelFt), flown: null });
const speed = (kt, mod = null, version = 1, mach = null) => ({ speed: { version, state: 'ASSIGNED', values: { kt, mach, mod } } });
const altitude = (alt, version = 1) => ({ vertical: { version, state: 'ASSIGNED', values: { alt } } });
function fly(ac, facts, seconds) { let now = ac; for (let t = 0; t < seconds; t++) now = follow(now, facts, ENV, 1); return now; }
const near = (a, b, by = 1) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);

test('a speed beyond the type: it keeps the one it has, and knows its limit', () => {
  const fast = fly(at(8000, 250), speed(350, '+'), 200);
  near(fast.kt, trueOfIndicated(250, 8000));
  assert.deepEqual([fast.limited.speed.limitKt, fast.limited.speed.isMax], [330, true]);
  const slow = fly(at(8000, 250), speed(120), 200);
  near(slow.kt, trueOfIndicated(250, 8000));
  assert.deepEqual([slow.limited.speed.limitKt, slow.limited.speed.isMax], [150, false]);
  const mach = fly(at(35000, 250), speed(null, null, 1, 0.9), 200);
  near(mach.kt, trueOfIndicated(250, 35000));
  assert.equal(mach.limited.speed.limitMach, 0.8);
  assert.equal(fly(at(35000, 250), speed(330), 5).limited.speed.limitMach, 0.8, 'too fast up there for its Mach number');
});

test('a speed it can fly, and a bound on the harmless side, are flown', () => {
  near(fly(at(8000, 250), speed(320), 200).kt, trueOfIndicated(320, 8000));
  near(fly(at(8000, 250), speed(160), 200).kt, trueOfIndicated(160, 8000));
  assert.equal(fly(at(8000, 250), speed(400, '-'), 5).limited.speed.keepKt, null, 'not more than 400');
  assert.equal(fly(at(8000, 250), speed(100, '+'), 5).limited.speed.keepKt, null, '100 or greater');
  assert.equal(fly(at(20000, 250), speed(180), 5).limited.speed.limitKt, 200, 'clean, high up');
});

test('the next instruction is looked at afresh; the same one is not', () => {
  const refused = fly(at(8000, 250), speed(350), 20);
  near(fly(refused, speed(280, null, 2), 200).kt, trueOfIndicated(280, 8000));
  const kept = refused.limited;
  assert.equal(fly(refused, speed(350), 20).limited, kept);
});

test('an altitude under 1,000 ft above the ground within 4 NM: it stays level (91.177)', () => {
  const low = fly(at(8000, 250), altitude(1), 300);
  assert.equal(low.levelFt, 8000);
  assert.equal(low.limited.altitude.floorFt, 3040, 'the hill beside it');
  assert.equal(fly(at(8000, 250), altitude(30), 10).levelFt, 8000);
  assert.ok(fly(at(8000, 250), altitude(31), 10).levelFt < 8000);
  const unknown = { ...ENV, groundFt: () => null };
  assert.ok(follow(at(8000, 250), altitude(1), unknown, 1).levelFt < 8000, 'no terrain known: nothing to go by');
});
