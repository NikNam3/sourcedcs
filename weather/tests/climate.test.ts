import assert from 'node:assert/strict';
import { test } from 'node:test';

import { makeWeather } from '../src/day.ts';
import { seedOf } from '../src/random.ts';
import { addDays, HOUR_MS, missionStart, plannedOffset } from '../src/time.ts';
import { categoryOf, type Category, PRESETS } from './helpers.ts';

const RESTART = 6;
const YEARS = 10;
// Design §5: over a year, 15:00Z to 03:00Z real time, when people fly.
const WANTED: Record<Category, number> = { VFR: 80, MVFR: 12, IFR: 6, LIFR: 2 };

type Count = Record<Category, number>;
const none = (): Count => ({ VFR: 0, MVFR: 0, IFR: 0, LIFR: 0 });
const shares = (count: Count): Count => {
  const sum = Object.values(count).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(count).map(([k, n]) => [k, Number(((100 * n) / sum).toFixed(1))])) as Count;
};

test('ten years over LTAG are as often bad as they should be, more in winter, hardly in summer', () => {
  const year = none();
  const months = Array.from({ length: 12 }, none);
  let pattern = '';
  for (let i = 0, date = '2026-01-01'; i < YEARS * 365; i++, date = addDays(date, 1)) {
    const day = makeWeather(seedOf(date), date, pattern, PRESETS);
    pattern = day.pattern;
    const start = missionStart(date, RESTART);
    for (let hour = 9; hour < 21; hour++) {
      const category = categoryOf(day.weather, start + plannedOffset(start) + hour * HOUR_MS);
      year[category]++;
      const month = months[Number(date.slice(5, 7)) - 1];
      if (month !== undefined) month[category]++;
    }
  }
  const got = shares(year);
  const table = months.map((m, i) => `${String(i + 1)}: ${JSON.stringify(shares(m))}`).join('\n');
  for (const [category, share] of Object.entries(WANTED) as [Category, number][]) {
    assert.ok(Math.abs(got[category] - share) <= 3, `${category}: ${JSON.stringify(got)}\n${table}`);
  }
  assert.ok(got.LIFR >= 0.7, `LIFR happens: ${JSON.stringify(got)}`);
  const vfr = (month: number): number => shares(months[month] ?? none()).VFR;
  assert.ok(vfr(6) >= 95 && vfr(7) >= 95, `summer is VFR\n${table}`);
  assert.ok(vfr(0) < 75 && vfr(0) > 45, `January is worse, and still mostly flyable\n${table}`);
  if (process.env.SHOW_CLIMATE !== undefined) console.log(JSON.stringify(got), `\n${table}`);
});
