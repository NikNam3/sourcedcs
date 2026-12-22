// One day's weather from its seed (design §5): the pattern follows from the day before and the month, and climate.ts's
// ranges give the rest. Fog lies on the in-game clock, around the sunrise of the day. Pure.

import {
  BAD_IN_SUMMER,
  BAD_IN_WINTER,
  MIST,
  type Pattern,
  type PatternClimate,
  PATTERNS,
  RADIATION_FOG,
  SUMMER_QNH_HPA,
  TEMPERATURE_C,
  VISIBILITY_M,
  WINTER,
} from './climate.ts';
import { createRandom, type Random } from './random.ts';
import { HOUR_MS, sunOf } from './time.ts';
import type { Clouds, FogKey, Presets, Weather, Wind } from './types.ts';

const DISSOLVE_MS = 10 * 60_000;
// Fog closes in and lifts over this long, from and to a visibility nobody reports as mist.
const SLIDE_MS = HOUR_MS;
const NO_FOG_VISIBILITY_M = 20_000;

const isPattern = (value: string): value is Pattern => Object.hasOwn(PATTERNS, value);
const round = (value: number, digits = 1): number => Number(value.toFixed(digits));
const turn = (deg: number): number => ((Math.round(deg) % 360) + 360) % 360;
const month = (date: string): number => Number(date.slice(5, 7)) - 1;
export const winterOf = (date: string): number => WINTER[month(date)] ?? 0;

function nextPattern(random: Random, previous: string, winter: number): Pattern {
  const from = PATTERNS[isPattern(previous) ? previous : 'FAIR'].next;
  const bad = BAD_IN_SUMMER + winter * (BAD_IN_WINTER - BAD_IN_SUMMER);
  return random.weighted([
    ['SETTLED', from.SETTLED],
    ['FAIR', from.FAIR],
    ['UNSETTLED', from.UNSETTLED * bad],
    ['FRONTAL', from.FRONTAL * bad],
  ]);
}

/** Fog keys that close in before `denseFrom`, hold until `denseUntil` and lift after it. */
export function fogBetween(denseFrom: number, denseUntil: number, visibilityM: number, thicknessM: number): FogKey[] {
  const key = (atZuluMs: number, seenM: number, highM: number): FogKey => ({
    atZuluMs: Math.round(atZuluMs),
    visibilityM: Math.round(seenM),
    thicknessM: Math.round(highM),
  });
  return [
    key(denseFrom - SLIDE_MS - DISSOLVE_MS, NO_FOG_VISIBILITY_M, 0),
    key(denseFrom - SLIDE_MS, NO_FOG_VISIBILITY_M, thicknessM),
    key(denseFrom, visibilityM, thicknessM),
    key(denseUntil, visibilityM, thicknessM),
    key(denseUntil + SLIDE_MS, NO_FOG_VISIBILITY_M, thicknessM),
    key(denseUntil + SLIDE_MS + DISSOLVE_MS, NO_FOG_VISIBILITY_M, 0),
  ];
}

/** The winds DCS has higher up, turning with height from the ground's. */
export function windsAloft(random: Random, date: string, ground: Wind, climate: PatternClimate['aloft']) {
  const strength = 0.5 + winterOf(date) / 2;
  const veer = random.between(...climate.veerDeg);
  const speed = (range: readonly [number, number]): number => round(random.between(...range) * strength);
  return {
    at2000: {
      fromDegTrue: turn(ground.fromDegTrue + veer),
      speedMps: Math.max(speed(climate.at2000), ground.speedMps),
    },
    at8000: { fromDegTrue: turn(random.between(240, 310)), speedMps: speed(climate.at8000) },
  };
}

function cloudsOf(random: Random, climate: PatternClimate, presets: Presets): Clouds | null {
  const offered = climate.clouds.filter(({ preset }) => preset === null || presets.has(preset));
  if (offered.length === 0) return null;
  const { preset, baseM } = random.weighted(offered.map((choice) => [choice, choice.weight] as const));
  if (preset === null) return null;
  const { baseMinM = 0, baseMaxM = Infinity } = presets.get(preset) ?? {};
  return { preset, baseM: Math.round(Math.min(Math.max(random.between(...baseM), baseMinM), baseMaxM)) };
}

function fogOf(random: Random, pattern: Pattern, date: string, clear: boolean): FogKey[] | null {
  const sunrise = sunOf(date).riseMs;
  const winter = winterOf(date);
  const [radiation, mist] = [random.next(), random.next()];
  const kind =
    clear && RADIATION_FOG.patterns.includes(pattern) && radiation < RADIATION_FOG.chance * winter
      ? RADIATION_FOG
      : MIST.patterns.includes(pattern) && mist < MIST.chance * winter
        ? MIST
        : null;
  if (kind === null) return null;
  return fogBetween(
    sunrise - random.between(...kind.formsBeforeSunriseH) * HOUR_MS,
    // Lifted is when the visibility is back, a slide after the dense fog ends.
    sunrise + random.between(...kind.liftsAfterSunriseH) * HOUR_MS - SLIDE_MS,
    random.between(...kind.visibilityM),
    random.between(...kind.thicknessM),
  );
}

export function makeWeather(
  seed: number,
  date: string,
  previousPattern: string,
  presets: Presets,
): { pattern: Pattern; weather: Weather } {
  const random = createRandom(seed);
  const winter = winterOf(date);
  const pattern = nextPattern(random, previousPattern, winter);
  const climate = PATTERNS[pattern];
  const clouds = cloudsOf(random, climate, presets);
  const keys = fogOf(random, pattern, date, clouds === null || clouds.preset === 'Preset1');
  const dense = keys?.some((key) => key.visibilityM <= RADIATION_FOG.visibilityM[1]) ?? false;
  const ground = {
    fromDegTrue: turn(random.between(...climate.wind.fromDegTrue)),
    speedMps: round(random.between(...(dense ? RADIATION_FOG.windMps : climate.wind.speedMps))),
  };
  const gusts = random.chance(climate.wind.gustChance);
  const visibilityM = Math.round(random.between(...VISIBILITY_M));
  return {
    pattern,
    weather: {
      wind: { ...ground, turbulenceMps: gusts ? round(random.between(...climate.wind.gustMps)) : 0 },
      aloft: windsAloft(random, date, ground, climate.aloft),
      visibilityM: Math.min(visibilityM, presets.get(clouds?.preset ?? '')?.visibilityM ?? Infinity),
      fog: keys === null ? null : { keys },
      clouds,
      temperatureSeaLevelC: round((TEMPERATURE_C[month(date)] ?? 15) + random.between(...climate.temperatureC)),
      qnhHpa: round(random.between(...climate.qnhHpa) + SUMMER_QNH_HPA * (1 - winter)),
    },
  };
}
