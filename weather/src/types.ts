// What the weather service reads and writes (the SOT's sot/src/domains/weather/documents.ts checks the same shapes).
// Heights are metres above mean sea level, winds are true and from, instants are Zulu ms since the epoch: `zulu` on the
// in-game clock, `real` on the wall's.

export type Wind = { fromDegTrue: number; speedMps: number };
export type FogKey = { atZuluMs: number; visibilityM: number; thicknessM: number };
export type Clouds = { preset: string; baseM: number };

export type Weather = {
  wind: Wind & { turbulenceMps: number };
  aloft: { at2000: Wind; at8000: Wind };
  visibilityM: number;
  fog: { keys: FogKey[] } | null;
  clouds: Clouds | null;
  temperatureSeaLevelC: number;
  qnhHpa: number;
};

/** The sky as the SOT answers it with a weather it holds. */
export type Sky = { state: string; layers?: { cover: string; baseM: number; thicknessM: number }[] };

export type Preset = {
  layers: { cover: string; baseOffsetM: number; thicknessM: number }[];
  precipitation: string;
  visibilityM?: number;
  baseMinM?: number;
  baseMaxM?: number;
};
export type Presets = ReadonlyMap<string, Preset>;

export type Day = {
  date: string; // the mission day, YYYY-MM-DD, from one restart hour to the next
  seed: number;
  pattern: string;
  source: 'AUTO' | 'REROLL' | 'ADMIN';
  requestId: string | null;
  by: string | null;
  at: number;
  anchor: { realMs: number; zuluMs: number } | null;
  weather: Weather & { sky?: Sky };
};

export type Running = 'AS_PLANNED' | 'OTHER' | 'UNKNOWN';
export type Plan = {
  restartHourZ: number;
  // The next start by the sunset rule, for the admin's page; a day's own `anchor` goes before it.
  nextStart: { realMs: number; zuluMs: number; utcOffsetHours: number };
  days: Day[];
  next: Day | null;
  usedRequestId: string | null;
  running: Running;
};

export type RequestWeather = Omit<Weather, 'aloft' | 'fog'> & {
  fog: { fromZ: string; untilZ: string; visibilityM: number } | null;
};
export type Request = { id: string; at: number; by: string | null } & (
  | { kind: 'REROLL' | 'AUTO' }
  | { kind: 'SET'; weather: RequestWeather; start: { date: string; localTime: string } | null }
);

export type Start = {
  at: number;
  date: string | null;
  requestId: string | null;
  requestAt: number | null;
  mode: 'PACKAGE' | 'SAVED' | 'FALLBACK';
  detail: string;
};

export type Chance = {
  kind: 'PROB30' | 'TEMPO';
  fromZuluMs: number;
  untilZuluMs: number;
  visibilityM: number;
  thicknessM: number;
};
export type Forecast = {
  issuedAtZuluMs: number;
  amendedAtZuluMs: number | null;
  offsetMs: number;
  untilZuluMs: number;
  segments: { fromZuluMs: number; weather: Weather | null }[];
  chances: Chance[];
  basis: string;
};

export type SimWeather = {
  wind: Wind;
  sky: Sky;
  temperatureSeaLevelC: number;
  qnhHpa: number;
};
