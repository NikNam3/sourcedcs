// The mission's weather as the briefing shows it (DES-V26 §7.2, V26-PLAN-4A step 1, ADR 0188): env.mission.weather,
// read by the load Eval (load-lua.ts), turned into SI units. One weather for the whole map; what it means at a field
// (temperature at its elevation, fog against its height, the ceiling above it) is the reader's: crc-sync works it out
// per field. DCS's dynamic weather is not modelled: the static briefing weather is the observation.
//
// Every field read is required: a mission without one is refused with the field's name, never filled in. What each
// field means is DCS's mission format; three readings are on the hand-check list (ADR 0188):
//   wind.atGround.dir      the direction the wind blows TO, so it comes FROM dir + 180 (windFrom below)
//   groundTurbulence       m/s added to the wind for its peak
//   fog                    the older fog (enable_fog, fog.visibility, fog.thickness); the newer fog2 is not read

import type { Precipitation } from '../../domains/weather/validate.ts';

export type MissionClouds =
  | { preset: string; baseM: number }
  | { preset: null; baseM: number; thicknessM: number; density: number; precipitation: Precipitation };

export type MissionWeather = {
  wind: { fromDegTrue: number; speedMps: number; turbulenceMps: number };
  visibilityM: number;
  fog: { visibilityM: number; thicknessM: number } | null;
  dust: { visibilityM: number } | null;
  clouds: MissionClouds;
  temperatureSeaLevelC: number;
  qnhHpa: number;
};

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

const HPA_PER_MMHG = 1.333223874;
// The older clouds' iprecptns, in the mission editor's order.
const PRECIPITATION_CODES: readonly Precipitation[] = ['NONE', 'RAIN', 'THUNDERSTORM', 'SNOW', 'SNOWSTORM'];

class Missing extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The object at `path` under `root`; throws Missing naming the path. */
function objectAt(root: unknown, path: string): Record<string, unknown> {
  let node: unknown = root;
  for (const key of path.split('.')) node = isObject(node) ? node[key] : undefined;
  if (!isObject(node)) throw new Missing(`${path} is missing`);
  return node;
}

/** The finite number at `path`; throws Missing naming the whole path. */
function numberAt(root: unknown, path: string): number {
  let value: unknown = root;
  for (const key of path.split('.')) value = isObject(value) ? value[key] : undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Missing(`${path} must be a number`);
  return value;
}

/** The mission's `dir` is where the wind blows to (see the head); a wind comes from the opposite direction. */
export function windFrom(dir: number): number {
  return (((dir + 180) % 360) + 360) % 360;
}

function cloudsOf(raw: unknown): MissionClouds {
  const clouds = objectAt(raw, 'clouds');
  const baseM = numberAt(raw, 'clouds.base');
  const { preset } = clouds;
  if (typeof preset === 'string' && preset !== '') return { preset, baseM };
  const code = numberAt(raw, 'clouds.iprecptns');
  const precipitation = PRECIPITATION_CODES[code];
  if (precipitation === undefined) throw new Missing(`clouds.iprecptns ${String(code)} is not a known precipitation`);
  return {
    preset: null,
    baseM,
    thicknessM: numberAt(raw, 'clouds.thickness'),
    density: numberAt(raw, 'clouds.density'),
    precipitation,
  };
}

export function parseMissionWeather(raw: unknown): Checked<MissionWeather> {
  try {
    objectAt(raw, 'wind.atGround');
    return {
      ok: true,
      value: {
        wind: {
          fromDegTrue: windFrom(numberAt(raw, 'wind.atGround.dir')),
          speedMps: numberAt(raw, 'wind.atGround.speed'),
          turbulenceMps: numberAt(raw, 'groundTurbulence'),
        },
        visibilityM: numberAt(raw, 'visibility.distance'),
        fog:
          isObject(raw) && raw.enable_fog === true
            ? { visibilityM: numberAt(raw, 'fog.visibility'), thicknessM: numberAt(raw, 'fog.thickness') }
            : null,
        dust: isObject(raw) && raw.enable_dust === true ? { visibilityM: numberAt(raw, 'dust_density') } : null,
        clouds: cloudsOf(raw),
        temperatureSeaLevelC: numberAt(raw, 'season.temperature'),
        qnhHpa: Math.round(numberAt(raw, 'qnh') * HPA_PER_MMHG * 100) / 100,
      },
    };
  } catch (error) {
    if (error instanceof Missing) return { ok: false, detail: error.message };
    throw error;
  }
}
