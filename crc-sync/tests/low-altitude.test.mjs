import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* The general terrain monitor (STATE-MODEL-PLAN-S4-ALERTS Task 15; STARS MSAW/LA, P/CG LOW ALTITUDE ALERT): a tracked
 * flight's Mode C, now or predicted within lookAheadSec, below the highest terrain within radiusNm plus marginFt. */

const require = createRequire(import.meta.url);
const { lowAltitudeOf, floorFt } = require('../src/alerts/low-altitude.js');

const CFG = { lookAheadSec: 30, stepSec: 10, radiusNm: 1, marginFt: 500 };
const M = 0.3048;
// Flat terrain at 1000 m, a 1500 m hill 2 NM north of 37.0 N.
const terrain = (lon, lat) => (Math.abs(lat - (37 + 2 / 60)) < 0.003 && Math.abs(lon - 35.5) < 0.003 ? 1500 : 1000);
const target = (over) => ({ trackId: '1', lat: 37, lon: 35.5, courseTrue: 0, groundSpeedKt: 0, airborne: true, ...over });

test('the floor is the highest terrain within radiusNm, plus the margin', () => {
  assert.equal(Math.round(floorFt(terrain, 37, 35.5, CFG)), Math.round(1000 / M + 500));
  assert.equal(Math.round(floorFt(terrain, 37 + 2 / 60, 35.5, CFG)), Math.round(1500 / M + 500));
  assert.equal(floorFt(() => null, 37, 35.5, CFG), null, 'no terrain known: no floor');
});

test('below the floor now, or predicted below it within the look-ahead; clear above it', () => {
  assert.deepEqual(lowAltitudeOf(target({}), 3500, 0, terrain, CFG), { predicted: false, altFt: 3500, floorFt: Math.round(1000 / M + 500) });
  assert.equal(lowAltitudeOf(target({}), 4000, 0, terrain, CFG), null);
  // 4000 ft heading north at 240 kt toward the hill (5,421 ft floor), 2 NM away: there in 30 s.
  const hill = lowAltitudeOf(target({ groundSpeedKt: 240 }), 4000, 0, terrain, CFG);
  assert.equal(hill.predicted, true);
  // descending 2000 fpm at 3,900 ft over the flat: 3,567 ft in 10 s, below 3,781.
  assert.equal(lowAltitudeOf(target({}), 3900, -2000, terrain, CFG).predicted, true);
});

test('on the ground, or with no Mode C: nothing', () => {
  assert.equal(lowAltitudeOf(target({ airborne: false }), 3300, 0, terrain, CFG), null);
  assert.equal(lowAltitudeOf(target({}), null, 0, terrain, CFG), null);
});
