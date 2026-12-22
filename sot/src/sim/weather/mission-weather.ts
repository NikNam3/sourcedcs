// The mission's weather as the briefing shows it (DES-V26 §7.2, V26-PLAN-4A step 1, ADR 0188): env.mission.weather,
// read by the load Eval (load-lua.ts), turned into SI units. One weather for the whole map; what it means at a field
// (temperature at its elevation, fog against its height, the ceiling above it) is the reader's: crc-sync works it out
// per field. DCS's dynamic weather is not modelled: the static briefing weather is the observation.
//
// Every field read is required: a mission without one is refused with the field's name, never filled in. What each
// field means is DCS's mission format (ADR 0188):
//   wind.atGround.dir      the direction the wind blows TO, so it comes FROM dir + 180 (windFrom below); checked by
//                          hand on the server 2026-12-21 (dir 300 seen from 120)
//   wind.at2000, at8000    the winds aloft, at 2,000 and 8,000 m above the sea, `dir` as at the ground. Nothing on the
//                          ground needs them, so a mission without one is not refused: its windsAloft is null
//   groundTurbulence       m/s added to the wind for its peak (still on the hand-check list)
//   fog2 (mode 4)          the mission editor's manual fog: a timeline of keys, each `time` seconds after the mission's
//                          start (start_time), with its visibility and thickness in metres; DCS slides between them
//                          (checked by hand 2026-12-21). The editor's modes (MissionEditor/modules/me_weather.lua):
//                          1 off, 4 manual, 2 a mode that keeps no keys (the automatic fog, as far as can be read).
//                          Only mode 4 carries numbers, so it is the only fog2 read: any other mode, or no fog2,
//                          falls back to the older fog (enable_fog, fog.visibility, fog.thickness) as one key at the
//                          start, else no fog ("report what DCS gives", the human, 2026-12-21). The thickness is read
//                          as a height above sea level, as before.
// The fog's keys carry the theater's local time (the mission's date and start_time, wall-face epoch ms); the answer
// turns them into Zulu (weather-tracker.ts), since a mission knows no UTC offset.

import type { Precipitation } from '../../domains/weather/validate.ts';

export type MissionClouds =
  | { preset: string; baseM: number }
  | { preset: null; baseM: number; thicknessM: number; density: number; precipitation: Precipitation };

export type FogKey = { atLocalMs: number; visibilityM: number; thicknessM: number };

/** The wind at a height above the sea. */
export type WindAloft = { altM: number; fromDegTrue: number; speedMps: number };

export type MissionWeather = {
  wind: { fromDegTrue: number; speedMps: number; turbulenceMps: number };
  windsAloft: WindAloft[] | null;
  visibilityM: number;
  fog: { keys: FogKey[] } | null;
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

/** The finite number at `path`; throws Missing naming the whole path (`under` before it, when given). */
function numberAt(root: unknown, path: string, under?: string): number {
  let value: unknown = root;
  for (const key of path.split('.')) value = isObject(value) ? value[key] : undefined;
  const named = under === undefined ? path : `${under}.${path}`;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Missing(`${named} must be a number`);
  return value;
}

/** The mission's `dir` is where the wind blows to (see the head); a wind comes from the opposite direction. */
export function windFrom(dir: number): number {
  return (((dir + 180) % 360) + 360) % 360;
}

const ALOFT_M = [2000, 8000] as const;

/** The winds aloft, lowest first, or null when the mission lacks one (see the head). */
function windsAloftOf(raw: unknown): WindAloft[] | null {
  try {
    return ALOFT_M.map((altM) => ({
      altM,
      fromDegTrue: windFrom(numberAt(raw, `wind.at${String(altM)}.dir`)),
      speedMps: numberAt(raw, `wind.at${String(altM)}.speed`),
    }));
  } catch (error) {
    if (error instanceof Missing) return null;
    throw error;
  }
}

/** The mission's start, local wall-face epoch ms, from env.mission's `date` and `start_time`. */
function startLocalMs(start: unknown): number {
  const ms = Date.UTC(numberAt(start, 'date.Year'), numberAt(start, 'date.Month') - 1, numberAt(start, 'date.Day'));
  return ms + numberAt(start, 'start_time') * 1000;
}

// The mission editor's manual fog (fog2's mode).
const FOG2_MANUAL = 4;

function fogKey(node: unknown, path: string, startMs: number, afterStartS: number): FogKey {
  return {
    atLocalMs: startMs + afterStartS * 1000,
    visibilityM: numberAt(node, 'visibility', path),
    thicknessM: numberAt(node, 'thickness', path),
  };
}

/** The fog as keys in time order (see the head), or null when the mission has none. */
function fogOf(raw: unknown, start: unknown): { keys: FogKey[] } | null {
  const fog2 = isObject(raw) && isObject(raw.fog2) ? raw.fog2 : null;
  if (fog2 !== null && fog2.mode === FOG2_MANUAL) {
    // net.lua2json gives a Lua list as a JSON array; a sparse one as an object keyed by index.
    const { manual } = fog2;
    const entries = Array.isArray(manual) ? manual : isObject(manual) ? Object.values(manual) : null;
    if (entries === null || entries.length === 0) throw new Missing('fog2.manual must be a list of fog keys');
    const startMs = startLocalMs(start);
    const keys = entries.map((node, i) => {
      const path = `fog2.manual[${String(i)}]`;
      return fogKey(node, path, startMs, numberAt(node, 'time', path));
    });
    return { keys: keys.sort((a, b) => a.atLocalMs - b.atLocalMs) };
  }
  if (isObject(raw) && raw.enable_fog === true)
    return { keys: [fogKey(objectAt(raw, 'fog'), 'fog', startLocalMs(start), 0)] };
  return null;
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

/**
 * @param raw env.mission.weather
 * @param start env.mission's `{ date, start_time }`: read only when the mission has fog, whose keys it dates
 */
export function parseMissionWeather(raw: unknown, start?: unknown): Checked<MissionWeather> {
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
        windsAloft: windsAloftOf(raw),
        visibilityM: numberAt(raw, 'visibility.distance'),
        fog: fogOf(raw, start),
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
