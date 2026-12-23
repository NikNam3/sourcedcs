// The plan (design §5): one weather per mission day, today and the next three, and the admin's open request worked out for
// the next start. A stored day never changes, but for a request: when the DCS machine reports a start with it, it becomes
// that day. Nothing is deleted and no item has two writers. Pure: the service reads, calls and sends.

import { PATTERNS } from './climate.ts';
import { fogBetween, makeWeather, windsAloft } from './day.ts';
import { createRandom, seedOf } from './random.ts';
import {
  addDays,
  dateMs,
  DAY_MS,
  daysBetween,
  HOUR_MS,
  missionDate,
  missionStart,
  nextAt,
  PLACE,
  plannedOffset,
} from './time.ts';
import type { Day, FogKey, Plan, Presets, Request, Running, SimWeather, Start, Weather } from './types.ts';

const DAYS_AHEAD = 3; // the next restart's and two after it, the admin page's outlook
const ADMIN_FOG_THICKNESS_M = 250;

export type PlanInput = {
  nowMs: number;
  restartHourZ: number;
  stored: Plan | null;
  request: Request | null;
  start: Start | null;
  sim: { weather: SimWeather; readAt: number } | null;
  presets: Presets;
  newSeed: () => number;
};

const shiftFog = (fog: Weather['fog'], ms: number): Weather['fog'] =>
  fog === null ? null : { keys: fog.keys.map((key): FogKey => ({ ...key, atZuluMs: key.atZuluMs + ms })) };

/** The in-game start an admin set, in Zulu, or null for the sunset rule. */
function requestedStart(request: Request): number | null {
  if (request.kind !== 'SET' || request.start === null) return null;
  const { date, localTime } = request.start;
  return Date.parse(`${date}T${localTime}:00Z`) - PLACE.utcOffsetHours * HOUR_MS;
}

/** An open request as a day, on the clock of the mission day `date`. */
function requestedDay(request: Request, date: string, previous: string, input: PlanInput): Day {
  const seed = seedOf(request.id);
  const base = { date, seed, requestId: request.id, by: request.by, at: request.at };
  if (request.kind !== 'SET') {
    return { ...base, anchor: null, source: 'REROLL', ...makeWeather(seed, date, previous, input.presets) };
  }
  const { fog, ...weather } = request.weather;
  const startReal = missionStart(date, input.restartHourZ);
  const zuluMs = requestedStart(request);
  const from = zuluMs ?? startReal + plannedOffset(startReal);
  const fogFrom = fog === null ? 0 : nextAt(fog.fromZ, from);
  const keys =
    fog === null ? null : fogBetween(fogFrom, nextAt(fog.untilZ, fogFrom), fog.visibilityM, ADMIN_FOG_THICKNESS_M);
  const aloft = windsAloft(createRandom(seed), date, weather.wind, PATTERNS.FAIR.aloft);
  const anchor = zuluMs === null ? null : { realMs: startReal, zuluMs };
  return {
    ...base,
    anchor,
    source: 'ADMIN',
    pattern: 'ADMIN',
    weather: { ...weather, aloft, fog: keys === null ? null : { keys } },
  };
}

/** `day` flown on another mission day: its fog moves along. */
function movedTo(day: Day, date: string): Day {
  return { ...day, date, weather: { ...day.weather, fog: shiftFog(day.weather.fog, dateMs(date) - dateMs(day.date)) } };
}

/** The day a used request became: the mission day of its first start. */
function usedDay(open: Day, start: Start, restartHourZ: number): Day {
  const realMs = start.requestAt ?? start.at;
  const date = missionDate(realMs, restartHourZ);
  // The fog of a day with its own start lies on that start's date already.
  return open.anchor === null ? movedTo(open, date) : { ...open, date, anchor: { ...open.anchor, realMs } };
}

const near = (a: number, b: number, by: number): boolean => Math.abs(a - b) <= by;
const layersOf = (sky: SimWeather['sky']): { baseM: number }[] => sky.layers ?? [];

/** Whether DCS flies `day`'s weather. The fog is left out: DCS answers it shifted to its start. */
function flies(day: Day, sim: SimWeather): boolean {
  const { wind, sky, temperatureSeaLevelC, qnhHpa } = day.weather;
  if (sky === undefined) return false;
  const [planned, seen] = [layersOf(sky), layersOf(sim.sky)];
  const turned = Math.abs(((wind.fromDegTrue - sim.wind.fromDegTrue + 540) % 360) - 180);
  return (
    near(wind.speedMps, sim.wind.speedMps, 0.2) &&
    (turned <= 1 || wind.speedMps < 0.2) &&
    near(temperatureSeaLevelC, sim.temperatureSeaLevelC, 0.2) &&
    near(qnhHpa, sim.qnhHpa, 0.5) &&
    planned.length === seen.length &&
    planned.every((layer, i) => near(layer.baseM, seen[i]?.baseM ?? Infinity, 5))
  );
}

/** The day whose weather DCS should have: the last start's, else today's. */
export function flownDay(plan: Plan, start: Start | null, nowMs: number): Day | undefined {
  const today = missionDate(nowMs, plan.restartHourZ);
  return plan.days.find((day) => day.date === start?.date) ?? plan.days.find((day) => day.date === today);
}

function runningOf(day: Day | undefined, { sim, start }: PlanInput): Running {
  // Before the SOT has read the new mission, its answer is still the last one's.
  if (sim === null || day?.weather.sky === undefined || (start !== null && sim.readAt < start.at)) return 'UNKNOWN';
  return flies(day, sim.weather) ? 'AS_PLANNED' : 'OTHER';
}

export function makePlan(input: PlanInput): Plan {
  const { nowMs, restartHourZ, stored, request, start, presets, newSeed } = input;
  const today = missionDate(nowMs, restartHourZ);
  const days = new Map((stored?.days ?? []).map((day) => [day.date, day]));

  let usedRequestId = stored?.usedRequestId ?? null;
  const open = stored?.next ?? null;
  if (start?.requestId != null && start.requestId !== usedRequestId) {
    if (open?.requestId === start.requestId) {
      const used = usedDay(open, start, restartHourZ);
      days.set(used.date, used);
    }
    usedRequestId = start.requestId;
  }

  // One day back is kept: DCS may still fly it after the restart hour.
  const planned: Day[] = [];
  const last = days.get(addDays(today, -1));
  if (last !== undefined) planned.push(last);
  for (let i = 0; i <= DAYS_AHEAD; i++) {
    const date = addDays(today, i);
    const known = days.get(date);
    if (known !== undefined) {
      planned.push(known);
      continue;
    }
    const seed = newSeed();
    const made = makeWeather(seed, date, planned.at(-1)?.pattern ?? '', presets);
    planned.push({ date, seed, source: 'AUTO', requestId: null, by: null, at: nowMs, anchor: null, ...made });
  }

  const isOpen = request !== null && request.kind !== 'AUTO' && request.id !== usedRequestId;
  const previous = planned.find((day) => day.date === today)?.pattern ?? '';
  const tomorrow = addDays(today, 1);
  // Worked out once a day and request, so its weather stands still while the panel shows it.
  const next = !isOpen
    ? null
    : open?.requestId === request.id && open.date === tomorrow
      ? open
      : requestedDay(request, tomorrow, previous, input);

  const realMs = nextRestart(nowMs, restartHourZ);
  const nextStart = { realMs, zuluMs: realMs + plannedOffset(realMs), utcOffsetHours: PLACE.utcOffsetHours };
  const plan: Plan = { restartHourZ, nextStart, days: planned, next, usedRequestId, running: 'UNKNOWN' };
  return { ...plan, running: runningOf(flownDay(plan, start, nowMs), input) };
}

/** The weather of the mission day `date`: planned, or after the last planned day that day's again. */
export function dayFor(days: readonly Day[], date: string): Day | undefined {
  const last = days.at(-1);
  if (last !== undefined && daysBetween(last.date, date) > 0) return movedTo(last, date);
  return days.find((day) => day.date === date);
}

/** When the mission day after the one of `nowMs` starts. */
export const nextRestart = (nowMs: number, restartHourZ: number): number =>
  missionStart(missionDate(nowMs, restartHourZ), restartHourZ) + DAY_MS;
