import assert from 'node:assert/strict';
import { test } from 'node:test';

import { makeWeather } from '../src/day.ts';
import {
  addDays,
  dateMs,
  DAY_MS,
  HOUR_MS,
  missionDate,
  missionStart,
  plannedOffset,
  sunOf,
  sunsets,
} from '../src/time.ts';
import { PRESETS } from './helpers.ts';

const at = (text: string): number => Date.parse(text);
const minutes = (ms: number): number => Math.round(ms / 60_000);

test("the in-game clock has its sunset within half an hour of 00:00Z real and shows the same minutes, whenever DCS starts (design §4's table)", () => {
  const local = (real: string): string =>
    new Date(at(real) + plannedOffset(at(real)) + 3 * HOUR_MS).toISOString().slice(0, 16);
  assert.equal(local('2026-12-22T06:00:00Z'), '2026-12-21T23:00');
  assert.equal(local('2026-06-21T06:00:00Z'), '2026-06-21T02:00');
  for (const real of ['2026-12-22T06:00:00Z', '2026-12-22T15:00:00Z', '2026-12-22T00:10:00Z', '2026-12-22T23:59:00Z']) {
    const midnight = at('2026-12-23T00:00:00Z');
    assert.equal(midnight + plannedOffset(at(real)), at('2026-12-22T14:00:00Z'));
  }
});

test('one mission ends where the next begins, but for a few days a year when the clock moves by one hour', () => {
  let moves = 0;
  for (let i = 0, date = '2026-01-01'; i < 365; i++, date = addDays(date, 1)) {
    const start = missionStart(date, 6);
    const offset = plannedOffset(start);
    assert.ok(Number.isInteger(offset / HOUR_MS), date);
    assert.ok(Math.abs(minutes(dateMs(date) + DAY_MS + offset - sunOf(date).setMs)) <= 30, date);
    const moved = Math.abs(minutes(plannedOffset(start + DAY_MS) - offset));
    assert.ok(moved === 0 || moved === 60, date);
    if (moved === 60) moves++;
  }
  assert.ok(moves <= 8, String(moves));
});

test('a mission day runs from restart to restart', () => {
  assert.equal(missionDate(at('2026-12-22T05:59:59Z'), 6), '2026-12-21');
  assert.equal(missionDate(at('2026-12-22T06:00:00Z'), 6), '2026-12-22');
});

test('the package names the hour of the sunset of each of the 366 days', () => {
  const all = sunsets();
  assert.equal(Object.keys(all).length, 366);
  assert.equal(all['12-22'], 14 * 3600);
});

test('a seed gives its day again, and another seed another', () => {
  const day = (seed: number) => makeWeather(seed, '2026-12-22', 'FAIR', PRESETS);
  assert.deepEqual(day(5), day(5));
  assert.notDeepEqual(day(5), day(6));
});

test('what DCS can show: bases in their range, low ceilings without rain, fog in order within the day', () => {
  let fogs = 0;
  for (let seed = 0; seed < 5000; seed++) {
    const date = addDays('2026-01-01', seed % 365);
    const { weather } = makeWeather(seed, date, 'FRONTAL', PRESETS);
    const { clouds, fog } = weather;
    if (clouds !== null) {
      const preset = PRESETS.get(clouds.preset);
      assert.ok(preset !== undefined);
      assert.ok(clouds.baseM >= (preset.baseMinM ?? 0) && clouds.baseM <= (preset.baseMaxM ?? 0), clouds.preset);
      if (clouds.baseM < 378) assert.equal(preset.precipitation, 'NONE');
      assert.ok(weather.visibilityM <= (preset.visibilityM ?? Infinity));
    }
    if (fog === null) continue;
    fogs++;
    const start = missionStart(date, 6);
    const from = start + plannedOffset(start);
    fog.keys.forEach((key, i) => {
      assert.ok(key.atZuluMs > (fog.keys[i - 1]?.atZuluMs ?? 0), 'in order');
    });
    // It may be there before the mission starts (summer nights are short); it lifts on its own mission day.
    const [first, last] = [fog.keys[0]?.atZuluMs ?? 0, fog.keys.at(-1)?.atZuluMs ?? 0];
    assert.ok(first > from - 6 * HOUR_MS && last > from && last < from + DAY_MS, `${date} on its mission day`);
  }
  assert.ok(fogs > 100);
});

test('without the presets in the SOT a day still has weather, with no clouds', () => {
  for (let seed = 0; seed < 50; seed++)
    assert.equal(makeWeather(seed, '2026-12-22', '', new Map()).weather.clouds, null);
});
