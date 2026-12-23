// What a forecaster would believe now (design §6): the plan with errors, which shrink to nothing as the time comes, and
// now and then a group for fog or worse rain that will not come. The errors come from the day's own seed, so a day is
// wrong in one way and is not wrong differently every hour. Issued at 00, 06, 12 and 18Z in-game; between two issues it changes
// only when what it is about changed (an admin's request, a mission that was not planned), which makes it amended.
// It says how the weather may turn out, and the public never gets to see the plan itself. Pure.

import { FALSE_ALARM, FORECAST_ERROR } from './climate.ts';
import { winterOf } from './day.ts';
import { dayFor, flownDay, nextRestart } from './plan.ts';
import { createRandom } from './random.ts';
import { DAY_MS, HOUR_MS, missionDate, missionStart, plannedOffset, sunOf } from './time.ts';
import type { Chance, Day, Forecast, Plan, Presets, Start, Weather } from './types.ts';

const ISSUE_EVERY_MS = 6 * HOUR_MS;
const OFFSET_STEP_MS = 90_000; // a measured clock this near to the last one is the same clock
const CLOCK_CHANGED_MS = 10 * 60_000;
const CHANCE_SEEN_OFF_MS = 3 * HOUR_MS; // this long before its time, it is clear that a false alarm was one
const ERROR_SALT = 0x5f3759df;

export type ForecastInput = {
  nowMs: number;
  plan: Plan;
  start: Start | null;
  /** In-game Zulu minus real time as DCS runs, or null when it does not. */
  measuredOffsetMs: number | null;
  /** DCS flies the theater the plan is for. */
  theaterPlanned: boolean;
  previous: Forecast | null;
  presets: Presets;
};

const clamp = (value: number): number => Math.min(Math.max(value, 0), 1);

function withErrors(day: Day, fromZuluMs: number, issuedAt: number, presets: Presets) {
  const random = createRandom(day.seed ^ ERROR_SALT);
  const unit = (): number => random.between(-1, 1);
  const errors = { fog: unit(), direction: unit(), speed: unit(), base: unit() };
  const ahead = (zuluMs: number): number => clamp((zuluMs - issuedAt) / (FORECAST_ERROR.fullAtH * HOUR_MS));
  const size = ahead(fromZuluMs);

  const { weather } = day;
  const { wind, clouds, fog } = weather;
  const believed: Weather = {
    ...weather,
    wind: {
      ...wind,
      fromDegTrue: (wind.fromDegTrue + errors.direction * FORECAST_ERROR.windDeg * size + 360) % 360,
      speedMps: Math.max(0, wind.speedMps + errors.speed * FORECAST_ERROR.windMps * size),
    },
    clouds:
      clouds === null
        ? null
        : { ...clouds, baseM: Math.round(clouds.baseM * (1 + errors.base * FORECAST_ERROR.base * size)) },
    fog:
      fog === null
        ? null
        : {
            keys: fog.keys.map((key) => ({
              ...key,
              atZuluMs: Math.round(key.atZuluMs + errors.fog * FORECAST_ERROR.fogMin * 60_000 * ahead(key.atZuluMs)),
            })),
          },
  };

  const kind = random.chance(FALSE_ALARM.prob30) ? 'PROB30' : 'TEMPO';
  const [alarm, when, seen] = [random.next(), random.next(), random.next()];
  const raining = clouds !== null && (presets.get(clouds.preset)?.precipitation ?? 'NONE') !== 'NONE';
  let chance: Chance | null = null;
  if (raining && alarm < FALSE_ALARM.rain) {
    const at = fromZuluMs + (3 + when * 15) * HOUR_MS;
    chance = {
      kind,
      fromZuluMs: Math.round(at),
      untilZuluMs: Math.round(at + 3 * HOUR_MS),
      visibilityM: Math.round(1700 + seen * 1000),
      thicknessM: 400,
    };
  } else if (!raining && fog === null && wind.speedMps < 5 && alarm < FALSE_ALARM.fog * winterOf(day.date)) {
    const { riseMs } = sunOf(day.date);
    chance = {
      kind,
      fromZuluMs: riseMs - 2 * HOUR_MS,
      untilZuluMs: riseMs + 2 * HOUR_MS,
      visibilityM: Math.round(700 + seen * 1500),
      thicknessM: 200,
    };
  }
  return { believed, chance };
}

export function makeForecast(input: ForecastInput): Forecast {
  const { nowMs, plan, start, measuredOffsetMs, theaterPlanned, previous, presets } = input;
  const { restartHourZ } = plan;
  const today = missionStart(missionDate(nowMs, restartHourZ), restartHourZ);
  const clock = measuredOffsetMs ?? plannedOffset(today);
  const same = previous !== null && Math.abs(previous.offsetMs - clock) <= OFFSET_STEP_MS;
  const offsetMs = same ? previous.offsetMs : Math.round(clock);
  const issuedAtZuluMs = Math.floor((nowMs + offsetMs) / ISSUE_EVERY_MS) * ISSUE_EVERY_MS;

  const segments: Forecast['segments'] = [];
  const chances: Chance[] = [];
  const basis = new Map<string, string>();
  const add = (day: Day, fromZuluMs: number, untilZuluMs: number): void => {
    const { believed, chance } = withErrors(day, fromZuluMs, issuedAtZuluMs, presets);
    segments.push({ fromZuluMs, weather: believed });
    basis.set(day.date.slice(5), String(day.seed));
    const [from, until] = [
      Math.max(chance?.fromZuluMs ?? 0, fromZuluMs),
      Math.min(chance?.untilZuluMs ?? 0, untilZuluMs),
    ];
    if (chance !== null && until - from >= HOUR_MS && from - issuedAtZuluMs > CHANCE_SEEN_OFF_MS) {
      chances.push({ ...chance, fromZuluMs: from, untilZuluMs: until });
    }
  };

  const restart = nextRestart(nowMs, restartHourZ);
  let untilZuluMs = restart + offsetMs;
  const flown = flownDay(plan, start, nowMs);
  if (flown !== undefined && theaterPlanned && plan.running !== 'OTHER') add(flown, issuedAtZuluMs, untilZuluMs);
  else {
    segments.push({ fromZuluMs: issuedAtZuluMs, weather: null });
    basis.set((flown?.date ?? missionDate(nowMs, restartHourZ)).slice(5), 'OTHER');
  }

  // The missions after it, unless an admin set the clock of the next one: then nothing is known on this clock.
  for (let at = restart; theaterPlanned && at < today + 3 * DAY_MS; at += DAY_MS) {
    const day = (at === restart ? plan.next : null) ?? dayFor(plan.days, missionDate(at, restartHourZ));
    if (day === undefined || day.anchor !== null) break;
    add(day, at + offsetMs, at + DAY_MS + offsetMs);
    untilZuluMs = at + DAY_MS + offsetMs;
  }

  const text = [...basis].map(([date, seed]) => `${date}=${seed}`).join(' ');
  const amended = previous !== null && previous.issuedAtZuluMs === issuedAtZuluMs && differs(previous, basis, offsetMs);
  const stillAmended = previous?.issuedAtZuluMs === issuedAtZuluMs ? previous.amendedAtZuluMs : null;
  return {
    issuedAtZuluMs,
    amendedAtZuluMs: amended ? Math.round(nowMs + offsetMs) : stillAmended,
    offsetMs,
    untilZuluMs,
    segments,
    chances,
    basis: text,
  };
}

/** Whether a day both forecasts name has other weather now, the clock was changed, or the forecast ends elsewhere. */
function differs(previous: Forecast, basis: ReadonlyMap<string, string>, offsetMs: number): boolean {
  const was = new Map(previous.basis.split(' ').map((part) => part.split('=') as [string, string]));
  return (
    Math.abs(previous.offsetMs - offsetMs) > CLOCK_CHANGED_MS ||
    [...basis].some(([date, seed]) => was.has(date) && was.get(date) !== seed)
  );
}
