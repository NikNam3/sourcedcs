// The dynamic weather's documents (docs/superpowers/specs/2026-12-22-dynamic-weather-design.md §5): what each item holds
// and who writes it. The SOT checks shape and ranges and stores; it plans nothing.
//   request   sourcedcs-web  the admin's change for the next restart. Its cloud base must lie in the range DCS allows for
//                            the preset (weather.cloud-presets); who and when are stamped from the send
//   plan      weather        the planned days, the open request worked out, and whether DCS runs what was planned
//   forecast  weather        what a forecaster would believe now
//   package   weather        what the DCS machine needs to start at any time, by itself
//   start     sourcedcs-web  the last start the DCS machine reported
//   fields    crc-sync       the airports' reports and the area forecast. Its inside is crc-sync's and the page's: only
//                            its outline is checked here
// Plan and forecast store a weather's clouds as DCS names them (the preset and its base); the SOT answers them with the sky as
// layers and the visibility the preset's rain leaves, as sim.weather (sim/weather/sky.ts), so nobody else needs the rule.

import type { Db } from '../../db/db.ts';
import { DomainRefusal } from '../../domain-refusal.ts';
import { skyAndVisibility } from '../../sim/weather/sky.ts';
import { createDocumentItem } from '../document-item.ts';
import type { ItemDef } from '../registry.ts';
import { Bad, type Check, checked, instant, isObject, listOf, number, oneOf, orNull, shape, text } from './check.ts';
import type { CloudPreset } from './validate.ts';

const TABLE = 'sot_weather.documents';

type Wind = { fromDegTrue: number; speedMps: number };
type GroundWind = Wind & { turbulenceMps: number };
type Clouds = { preset: string; baseM: number };
type FogKey = { atZuluMs: number; visibilityM: number; thicknessM: number };

/** A weather as it is planned; heights are metres above mean sea level. */
export type PlannedWeather = {
  wind: GroundWind;
  aloft: { at2000: Wind; at8000: Wind };
  visibilityM: number;
  fog: { keys: FogKey[] } | null;
  clouds: Clouds | null;
  temperatureSeaLevelC: number;
  qnhHpa: number;
};

const metres = number(0, 100_000);
const degrees = number(0, 360);
const speed = number(0, 100);
const temperature = number(-50, 55);
const qnh = number(940, 1060);
const date = text(10, /^\d{4}-\d{2}-\d{2}$/);
const clock = text(5, /^([01]\d|2[0-3]):[0-5]\d$/);
const id = text(64, /^[A-Za-z0-9-]+$/);

const wind = shape<Wind>({ fromDegTrue: degrees, speedMps: speed });
const groundWind = shape<GroundWind>({ fromDegTrue: degrees, speedMps: number(0, 40), turbulenceMps: number(0, 40) });
const clouds = shape<Clouds>({ preset: text(40, /^[A-Za-z][A-Za-z0-9_]*$/), baseM: number(0, 15_000) });
const fogKey = shape<FogKey>({ atZuluMs: instant, visibilityM: metres, thicknessM: metres });

const weather = shape<PlannedWeather>({
  wind: groundWind,
  aloft: shape({ at2000: wind, at8000: wind }),
  visibilityM: metres,
  fog: orNull(shape({ keys: listOf(fogKey, 1, 100) })),
  clouds: orNull(clouds),
  temperatureSeaLevelC: temperature,
  qnhHpa: qnh,
});

// ── request ──

export type RequestWeather = {
  wind: GroundWind;
  clouds: Clouds | null;
  visibilityM: number;
  fog: { fromZ: string; untilZ: string; visibilityM: number } | null;
  temperatureSeaLevelC: number;
  qnhHpa: number;
};
export type Request =
  | { id: string; kind: 'REROLL' | 'AUTO' }
  | { id: string; kind: 'SET'; weather: RequestWeather; start: { date: string; localTime: string } | null };

const requestWeather = shape<RequestWeather>({
  wind: groundWind,
  clouds: orNull(clouds),
  visibilityM: number(100, 100_000),
  fog: orNull(shape({ fromZ: clock, untilZ: clock, visibilityM: number(50, 10_000) })),
  temperatureSeaLevelC: temperature,
  qnhHpa: qnh,
});
const setRequest = shape<Extract<Request, { kind: 'SET' }>>({
  id,
  kind: oneOf('SET'),
  weather: requestWeather,
  start: orNull(shape({ date, localTime: clock })),
});
const plainRequest = shape<Extract<Request, { kind: 'REROLL' | 'AUTO' }>>({ id, kind: oneOf('REROLL', 'AUTO') });
const request: Check<Request> = (value, at) => {
  const checkedValue = isObject(value) && value.kind === 'SET' ? setRequest(value, at) : plainRequest(value, at);
  const day = checkedValue.kind === 'SET' ? checkedValue.start?.date : undefined;
  if (day !== undefined && Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw new Bad(`${at}.start.date is no date`);
  return checkedValue;
};

const FT_PER_M = 3.28084;
const feet = (m: number): string => `${String(Math.round((m * FT_PER_M) / 100) * 100)} ft`;

/** The preset is one DCS offers, and its base one DCS allows with it. */
function checkClouds(value: Request, presets: ReadonlyMap<string, CloudPreset>): void {
  if (value.kind !== 'SET' || value.weather.clouds === null) return;
  const { preset, baseM } = value.weather.clouds;
  const record = presets.get(preset);
  if (record === undefined) throw new DomainRefusal(400, `Cloud preset ${preset} is not known`);
  const { baseMinM = 0, baseMaxM = Infinity } = record;
  if (baseM < baseMinM || baseM > baseMaxM) {
    throw new DomainRefusal(400, `Cloud base out of range: ${feet(baseMinM)} to ${feet(baseMaxM)} MSL`);
  }
}

// ── plan ──

export type Day = {
  date: string;
  seed: number;
  pattern: string;
  source: 'AUTO' | 'REROLL' | 'ADMIN';
  requestId: string | null;
  by: string | null;
  at: number;
  // The start an admin set: the in-game clock runs from here. Null: the sunset rule.
  anchor: { realMs: number; zuluMs: number } | null;
  weather: PlannedWeather;
};
export type Plan = {
  restartHourZ: number;
  nextStart: { realMs: number; zuluMs: number; utcOffsetHours: number };
  days: Day[];
  next: Day | null;
  usedRequestId: string | null;
  running: 'AS_PLANNED' | 'OTHER' | 'UNKNOWN';
};

const day = shape<Day>({
  date,
  seed: number(0, 0xffffffff),
  pattern: text(20),
  source: oneOf('AUTO', 'REROLL', 'ADMIN'),
  requestId: orNull(id),
  by: orNull(text(200)),
  at: instant,
  anchor: orNull(shape({ realMs: instant, zuluMs: instant })),
  weather,
});
const plan = shape<Plan>({
  restartHourZ: number(0, 23),
  nextStart: shape({ realMs: instant, zuluMs: instant, utcOffsetHours: number(-14, 14) }),
  days: listOf(day, 1, 8),
  next: orNull(day),
  usedRequestId: orNull(id),
  running: oneOf('AS_PLANNED', 'OTHER', 'UNKNOWN'),
});

// ── forecast ──

export type Forecast = {
  issuedAtZuluMs: number;
  amendedAtZuluMs: number | null;
  offsetMs: number;
  untilZuluMs: number;
  // A weather of null is the running mission's own (sim.weather): DCS flies something that was not planned.
  segments: { fromZuluMs: number; weather: PlannedWeather | null }[];
  chances: {
    kind: 'PROB30' | 'TEMPO';
    fromZuluMs: number;
    untilZuluMs: number;
    visibilityM: number;
    thicknessM: number;
  }[];
  basis: string;
};

const TEN_YEARS_MS = 10 * 366 * 86_400_000;
const offset = number(-TEN_YEARS_MS * 10, TEN_YEARS_MS * 10);
const forecast = shape<Forecast>({
  issuedAtZuluMs: instant,
  amendedAtZuluMs: orNull(instant),
  offsetMs: offset,
  untilZuluMs: instant,
  segments: listOf(shape({ fromZuluMs: instant, weather: orNull(weather) }), 1, 8),
  chances: listOf(
    shape<Forecast['chances'][number]>({
      kind: oneOf('PROB30', 'TEMPO'),
      fromZuluMs: instant,
      untilZuluMs: instant,
      visibilityM: metres,
      thicknessM: metres,
    }),
    0,
    8,
  ),
  basis: text(200),
});

// ── package and start ──

// A mission's weather table as Lua text, without its fog. DCS runs the mission file as code, so the DCS machine checks it
// again before it writes it (tools/dcs-host/prepare-mission.ps1); here only the characters such a table needs are let
// through. The fog is a timeline on the in-game clock (seconds since the epoch, Zulu), which the DCS machine counts from
// the start it works out.
const table = text(4000, /^[\w\s[\]{}"=,.-]*$/);
const seconds = number(-86_400, 2 * 86_400);

type PackageFogKey = { zuluS: number; visibilityM: number; thicknessM: number };
type Mission = { date: string; table: string; fog: PackageFogKey[] };
export type Package = {
  version: 1;
  theater: string;
  restartHourZ: number;
  utcOffsetHours: number;
  sunset: Record<string, number>;
  days: (Mission & { requestId: string | null; anchor: { realS: number; zuluS: number } | null })[];
  request: (Mission & { id: string; startZuluS: number | null }) | null;
};

const mission = {
  date,
  table,
  fog: listOf(shape<PackageFogKey>({ zuluS: instant, visibilityM: metres, thicknessM: metres }), 0, 100),
};
const sunset: Check<Record<string, number>> = (value, at) => {
  if (!isObject(value) || Object.keys(value).length !== 366) throw new Bad(`${at} must name the 366 days of a year`);
  const entries = Object.entries(value).map(([key, s]) => {
    if (!/^\d{2}-\d{2}$/.test(key)) throw new Bad(`${at}.${key} is no day (MM-DD)`);
    return [key, seconds(s, `${at}.${key}`)] as const;
  });
  return Object.fromEntries(entries);
};
const packageValue = shape<Package>({
  version: (value, at) => {
    if (value !== 1) throw new Bad(`${at} must be 1`);
    return 1;
  },
  theater: text(40),
  restartHourZ: number(0, 23),
  utcOffsetHours: number(-14, 14),
  sunset,
  days: listOf(
    shape<Package['days'][number]>({
      ...mission,
      requestId: orNull(id),
      anchor: orNull(shape({ realS: instant, zuluS: instant })),
    }),
    1,
    8,
  ),
  request: orNull(shape<NonNullable<Package['request']>>({ ...mission, id, startZuluS: orNull(instant) })),
});

export type Start = {
  at: number;
  date: string | null;
  requestId: string | null;
  requestAt: number | null;
  mode: 'PACKAGE' | 'SAVED' | 'FALLBACK';
  detail: string;
};
const start = shape<Start>({
  at: instant,
  date: orNull(date),
  requestId: orNull(id),
  requestAt: orNull(instant),
  mode: oneOf('PACKAGE', 'SAVED', 'FALLBACK'),
  detail: text(500),
});

// ── fields ──

export type Fields = { offsetMs: number; atZuluMs: number; fields: Record<string, unknown>; area: unknown[] };
const fields = shape<Fields>({
  offsetMs: offset,
  atZuluMs: instant,
  fields: (value, at) => {
    if (!isObject(value) || !Object.keys(value).every((key) => /^[A-Z0-9_-]{1,32}$/.test(key))) {
      throw new Bad(`${at} must be reports by field id`);
    }
    return value;
  },
  area: listOf((value: unknown) => value, 0, 8),
});

/** A stored weather as the SOT answers it: with its sky as layers, and no better visibility than its rain leaves. */
const answered = (
  value: PlannedWeather,
  presets: ReadonlyMap<string, CloudPreset>,
): PlannedWeather & ReturnType<typeof skyAndVisibility> => ({
  ...value,
  ...skyAndVisibility(value.clouds, value.visibilityM, presets),
});

export function createDocuments({
  now,
  readPresets,
}: {
  now: () => Date;
  readPresets: (db: Db) => Promise<ReadonlyMap<string, CloudPreset>>;
}): Record<string, ItemDef> {
  const document = <V>(item: string, sender: string, check: Check<V>) => ({
    table: TABLE,
    item,
    sender,
    now,
    validate: (value: unknown) => checked(check, value),
  });
  return {
    request: createDocumentItem<Request, Request & { at: number; by: string | null }>({
      ...document('request', 'sourcedcs-web', request),
      rules: async (tx, value) => {
        checkClouds(value, await readPresets(tx));
      },
      stamp: (value, { actor }, at) => ({ ...value, at: at.getTime(), by: actor.name }),
    }),
    plan: createDocumentItem({
      ...document('plan', 'weather', plan),
      view: async (db, value: Plan) => {
        const presets = await readPresets(db);
        const view = (one: Day) => ({ ...one, weather: answered(one.weather, presets) });
        return { ...value, days: value.days.map(view), next: value.next === null ? null : view(value.next) };
      },
    }),
    forecast: createDocumentItem({
      ...document('forecast', 'weather', forecast),
      view: async (db, value: Forecast) => {
        const presets = await readPresets(db);
        return {
          ...value,
          segments: value.segments.map((s) => ({
            ...s,
            weather: s.weather === null ? null : answered(s.weather, presets),
          })),
        };
      },
    }),
    package: createDocumentItem(document('package', 'weather', packageValue)),
    start: createDocumentItem(document('start', 'sourcedcs-web', start)),
    fields: createDocumentItem(document('fields', 'crc-sync', fields)),
  };
}
