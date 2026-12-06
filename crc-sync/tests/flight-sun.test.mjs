// Sunrise and sunset (STATE-MODEL-PLAN-S1 Task 13; docs/wip/DES-STATE-MODEL.md §5.2 surface: "sunrise and sunset come
// from the field's position and the mission date"; 7110.65 3-9-4's day/night LUAW rules). NOAA's solar position
// equations, zenith 90.833° (refraction and the sun's radius). Stage 2's Lookups.daylight calls daylight().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { sunTimes, daylight } = require('../src/flight/sun.js');

const MIN = 60 * 1000;
const utc = (y, mo, d, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi);
const near = (got, want, what) => assert.ok(Math.abs(got - want) <= 3 * MIN,
  `${what}: ${new Date(got).toISOString()} is not within 3 min of ${new Date(want).toISOString()}`);

test('the equator at the equinox: rise 06:04, set 18:11 UTC (NOAA, ± 3 min)', () => {
  const day = utc(2026, 3, 20, 12);
  const got = sunTimes(0, 0, day);
  near(got.riseMs, utc(2026, 3, 20, 6, 4), 'rise');
  near(got.setMs, utc(2026, 3, 20, 18, 11), 'set');
  assert.deepEqual(sunTimes(0, 0, utc(2026, 3, 20, 0, 1)), got, 'any time of the UTC day gives that day');
});

test('Svalbard: midnight sun in June, polar night in December', () => {
  assert.deepEqual(sunTimes(78, 15, utc(2026, 6, 21)), { always: 'DAY' });
  assert.deepEqual(sunTimes(78, 15, utc(2026, 12, 21)), { always: 'NIGHT' });
});

test('daylight: DAY between rise and set, NIGHT outside, the polar answers as they are', () => {
  assert.equal(daylight(0, 0, utc(2026, 3, 20, 12)), 'DAY');
  assert.equal(daylight(0, 0, utc(2026, 3, 20, 3)), 'NIGHT');
  assert.equal(daylight(0, 0, utc(2026, 3, 20, 21)), 'NIGHT');
  assert.equal(daylight(78, 15, utc(2026, 6, 21, 0)), 'DAY');
  assert.equal(daylight(78, 15, utc(2026, 12, 21, 12)), 'NIGHT');
});

test('daylight across the UTC day: 150 E at 22:00 UTC is local morning', () => {
  assert.equal(daylight(-33.9, 151.2, utc(2026, 3, 20, 22)), 'DAY');
  assert.equal(daylight(-33.9, 151.2, utc(2026, 3, 20, 12)), 'NIGHT');
  assert.equal(daylight(37, -122, utc(2026, 6, 21, 2)), 'DAY', '19:00 local in California in June');
});

test('Incirlik (37.0 N, 35.4 E), 2026-12-06: the sun rises before 05:00 and sets after 14:00 UTC', () => {
  const got = sunTimes(37.0, 35.4, utc(2026, 12, 6));
  assert.ok(got.riseMs > utc(2026, 12, 6, 4) && got.riseMs < utc(2026, 12, 6, 5), new Date(got.riseMs).toISOString());
  assert.ok(got.setMs > utc(2026, 12, 6, 14) && got.setMs < utc(2026, 12, 6, 15), new Date(got.setMs).toISOString());
});
