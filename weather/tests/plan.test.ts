import assert from 'node:assert/strict';
import { test } from 'node:test';

import { makeForecast } from '../src/forecast.ts';
import { makePackage } from '../src/package.ts';
import { dayFor, makePlan, type PlanInput } from '../src/plan.ts';
import { HOUR_MS, plannedOffset } from '../src/time.ts';
import type { Forecast, Plan, Request, SimWeather, Start } from '../src/types.ts';
import { PRESETS } from './helpers.ts';

const at = (text: string): number => Date.parse(text);
const NOW = at('2026-12-22T15:35:00Z');
const base: PlanInput = {
  nowMs: NOW,
  restartHourZ: 6,
  stored: null,
  request: null,
  start: null,
  sim: null,
  presets: PRESETS,
  newSeed: () => 1234,
};
let seed = 100;
const plan = (over: Partial<PlanInput> = {}): Plan => makePlan({ ...base, newSeed: () => seed++, ...over });
const dates = (p: Plan): string[] => p.days.map((day) => day.date);

const REQUEST: Request = {
  id: 'r-1',
  at: NOW,
  by: 'Admin',
  kind: 'SET',
  start: null,
  weather: {
    wind: { fromDegTrue: 200, speedMps: 5, turbulenceMps: 0 },
    clouds: { preset: 'Preset18', baseM: 200 },
    visibilityM: 9000,
    fog: { fromZ: '02:00', untilZ: '07:30', visibilityM: 800 },
    temperatureSeaLevelC: 8,
    qnhHpa: 1010,
  },
};
const started = (over: Partial<Start>): Start => ({
  at: at('2026-12-23T06:02:00Z'),
  date: '2026-12-23',
  requestId: null,
  requestAt: null,
  mode: 'PACKAGE',
  detail: '',
  ...over,
});
const withStart = (date: string, localTime: string): Request => ({ ...REQUEST, start: { date, localTime } });

test('today and the next three days are planned once and then stand', () => {
  const first = plan();
  assert.deepEqual(dates(first), ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
  assert.deepEqual(plan({ stored: first }), first);
  const later = plan({ stored: first, nowMs: at('2026-12-23T06:00:00Z') });
  assert.deepEqual(dates(later), ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26']);
  assert.deepEqual(later.days.slice(0, 4), first.days);
  const zuluMs = at('2026-12-22T20:25:00Z');
  assert.ok(
    first.nextStart.realMs === at('2026-12-23T06:00:00Z') && Math.abs(first.nextStart.zuluMs - zuluMs) < 90_000,
  );
});

test('after the last planned day that day repeats, its fog on the right date', () => {
  const { days } = plan({ request: REQUEST });
  const last = days.at(-1);
  assert.ok(last !== undefined);
  const again = dayFor(days, '2026-12-30');
  assert.equal(again?.date, '2026-12-30');
  assert.deepEqual(again.weather.wind, last.weather.wind);
});

test("an admin's request is the next start's, becomes that day once, and stays it", () => {
  const first = plan();
  const open = plan({ stored: first, request: REQUEST });
  assert.deepEqual(open.days, first.days);
  assert.equal(open.next?.source, 'ADMIN');
  assert.equal(makePackage(open, NOW).request?.id, 'r-1');
  // 02:00Z to 07:30Z in-game, of the mission day the restart begins
  assert.deepEqual(
    open.next.weather.fog?.keys.slice(2, 4).map((key) => key.atZuluMs),
    [at('2026-12-23T02:00:00Z'), at('2026-12-23T07:30:00Z')],
  );

  const start = started({ requestId: 'r-1', requestAt: at('2026-12-23T06:02:00Z') });
  const used = plan({ stored: open, request: REQUEST, start, nowMs: start.at });
  assert.equal(used.next, null);
  assert.equal(used.usedRequestId, 'r-1');
  assert.deepEqual(used.days.find((day) => day.date === '2026-12-23')?.weather, open.next.weather);
  assert.equal(makePackage(used, start.at).days[0]?.requestId, 'r-1');
  // a crash later that day reports the same request again; the next day is automatic
  const crash = { ...start, at: start.at + 5 * HOUR_MS };
  assert.deepEqual(plan({ stored: used, request: REQUEST, start: crash, nowMs: crash.at }).days, used.days);
  const next = plan({ stored: used, request: REQUEST, start: crash, nowMs: at('2026-12-24T06:00:00Z') });
  assert.equal(next.days.find((day) => day.date === '2026-12-24')?.source, 'AUTO');
});

test('taken by an unplanned restart the same day, its fog comes on that day', () => {
  const open = plan({ request: REQUEST });
  const now = at('2026-12-22T17:00:00Z');
  const used = plan({
    stored: open,
    request: REQUEST,
    start: started({ at: now, date: '2026-12-22', requestId: 'r-1', requestAt: now }),
    nowMs: now,
  });
  const today = used.days.find((day) => day.date === '2026-12-22');
  assert.equal(today?.weather.fog?.keys[2]?.atZuluMs, at('2026-12-22T02:00:00Z'));
});

test('its own start time counts for that one start', () => {
  const request = withStart('2026-07-01', '14:00');
  const open = plan({ request });
  const zuluMs = at('2026-07-01T11:00:00Z');
  assert.equal(makePackage(open, NOW).request?.startZuluS, zuluMs / 1000);
  assert.equal(
    open.next?.weather.fog?.keys[2]?.atZuluMs,
    at('2026-07-02T02:00:00Z'),
    'the first 02:00Z after the start',
  );
  const requestAt = at('2026-12-23T06:02:00Z');
  const used = plan({ stored: open, request, start: started({ requestId: 'r-1', requestAt }), nowMs: requestAt });
  assert.deepEqual(used.days.find((day) => day.date === '2026-12-23')?.anchor, { realMs: requestAt, zuluMs });
});

test('a re-roll is other weather, the same each time it is asked; back to automatic drops the request', () => {
  const first = plan();
  const reroll = (id: string): Request => ({ id, at: NOW, by: 'Admin', kind: 'REROLL' });
  const one = plan({ stored: first, request: reroll('a') });
  assert.equal(one.next?.source, 'REROLL');
  assert.deepEqual(plan({ stored: one, request: reroll('a') }).next, one.next);
  assert.notDeepEqual(plan({ stored: one, request: reroll('b') }).next?.weather, one.next.weather);
  assert.equal(plan({ stored: one, request: { id: 'c', at: NOW, by: 'Admin', kind: 'AUTO' } }).next, null);
});

test('it says whether DCS flies the plan, and nothing before the new mission was read', () => {
  const stored = plan();
  const [day] = stored.days;
  assert.ok(day !== undefined);
  const { wind, temperatureSeaLevelC, qnhHpa } = day.weather;
  const sky = { state: 'OK', layers: [{ cover: 'BKN', baseM: 1000, thicknessM: 500 }] };
  day.weather.sky = sky; // as the SOT answers it
  const sim = (over: Partial<SimWeather> = {}, readAt = NOW) => ({
    weather: { wind, sky, temperatureSeaLevelC, qnhHpa, ...over },
    readAt,
  });
  const running = (over: Partial<PlanInput>) => plan({ stored, ...over }).running;
  assert.equal(running({}), 'UNKNOWN');
  assert.equal(running({ sim: sim() }), 'AS_PLANNED');
  assert.equal(running({ sim: sim({ qnhHpa: qnhHpa + 5 }) }), 'OTHER');
  assert.equal(running({ sim: sim({ sky: { state: 'OK', layers: [] } }) }), 'OTHER');
  const start = started({ at: NOW, date: '2026-12-22' });
  assert.equal(running({ sim: sim({ qnhHpa: 990 }, NOW - 1), start }), 'UNKNOWN');
});

test('the package is small enough for the SOT and names the days from today on', () => {
  const open = plan({ request: REQUEST });
  const pack = makePackage(
    plan({ stored: open, request: REQUEST, nowMs: at('2026-12-23T06:00:00Z') }),
    at('2026-12-23T06:00:00Z'),
  );
  assert.deepEqual(
    pack.days.map((day) => day.date),
    ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'],
  );
  assert.ok(JSON.stringify(pack).length < 50_000);
});

// ── forecast ──

const forecast = (p: Plan, over: Partial<Parameters<typeof makeForecast>[0]> = {}): Forecast =>
  makeForecast({
    nowMs: NOW,
    plan: p,
    start: null,
    measuredOffsetMs: null,
    theaterPlanned: true,
    previous: null,
    presets: PRESETS,
    ...over,
  });

test('a forecast covers at least 24 hours and changes at the restart, on the in-game clock', () => {
  const f = forecast(plan());
  const offset = plannedOffset(at('2026-12-22T06:00:00Z'));
  assert.equal(f.offsetMs, offset);
  assert.equal(new Date(f.issuedAtZuluMs).toISOString(), '2026-12-22T06:00:00.000Z');
  assert.equal(f.segments[1]?.fromZuluMs, at('2026-12-23T06:00:00Z') + offset);
  assert.ok(f.untilZuluMs >= f.issuedAtZuluMs + 24 * HOUR_MS);
});

test('what flies now is forecast as it is; tomorrow is off within its limits, and less off later', () => {
  let off = 0;
  for (let i = 0; i < 200; i++) {
    const p = plan();
    const f = forecast(p);
    const [today, tomorrow] = p.days;
    assert.ok(today !== undefined && tomorrow !== undefined);
    assert.deepEqual(f.segments[0]?.weather?.wind, today.weather.wind);
    const wrong = (g: Forecast, segment: number): number =>
      Math.abs((g.segments[segment]?.weather?.wind.speedMps ?? 0) - tomorrow.weather.wind.speedMps);
    assert.ok(wrong(f, 1) <= 2.06);
    off += wrong(f, 1);
    const nearer = forecast(p, { nowMs: at('2026-12-23T03:00:00Z') });
    assert.ok(wrong(nearer, 1) <= wrong(f, 1) + 1e-9);
    (tomorrow.weather.fog?.keys ?? []).forEach((key, k) => {
      const believed = f.segments[1]?.weather?.fog?.keys ?? [];
      assert.ok(Math.abs((believed[k]?.atZuluMs ?? 0) - key.atZuluMs) <= 90 * 60_000);
      assert.ok(k === 0 || (believed[k]?.atZuluMs ?? 0) > (believed[k - 1]?.atZuluMs ?? 0), 'in order');
    });
  }
  assert.ok(off > 20, 'it is wrong at all');
});

test('it names fog and rain that will not come, never for the next hours', () => {
  const all = Array.from({ length: 300 }, () => forecast(plan())).flatMap((f) =>
    f.chances.map((chance) => ({ chance, issued: f.issuedAtZuluMs })),
  );
  assert.ok(all.length > 20);
  for (const { chance, issued } of all) assert.ok(chance.fromZuluMs - issued > 3 * HOUR_MS);
});

test('it is amended when a request or another mission changes it, not when a new day begins', () => {
  const p = plan();
  const first = forecast(p);
  assert.equal(first.amendedAtZuluMs, null);
  assert.deepEqual(forecast(p, { previous: first, nowMs: NOW + 60_000 }), first, 'a minute later it is the same');
  const asked = plan({ stored: p, request: REQUEST });
  const amended = forecast(asked, { previous: first, nowMs: NOW + 60_000 });
  assert.equal(amended.amendedAtZuluMs, NOW + 60_000 + first.offsetMs);
  assert.equal(forecast(asked, { previous: amended, nowMs: NOW + 120_000 }).amendedAtZuluMs, amended.amendedAtZuluMs);
  const other = forecast({ ...p, running: 'OTHER' }, { previous: first });
  assert.equal(other.segments[0]?.weather, null);
  assert.notEqual(other.amendedAtZuluMs, null);
  const morning = at('2026-12-23T05:59:00Z');
  const before = forecast(p, { nowMs: morning });
  const after = forecast(plan({ stored: p, nowMs: morning + 120_000 }), { nowMs: morning + 120_000, previous: before });
  assert.equal(after.amendedAtZuluMs, null);
});

test("it ends at the restart when an admin set that start's clock, and for a theater it does not plan", () => {
  const restart = at('2026-12-23T06:00:00Z');
  for (const f of [
    forecast(plan({ request: withStart('2026-07-01', '14:00') })),
    forecast(plan(), { theaterPlanned: false }),
  ]) {
    assert.equal(f.segments.length, 1);
    assert.equal(f.untilZuluMs, restart + f.offsetMs);
  }
});
