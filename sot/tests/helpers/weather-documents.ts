// One valid value of each dynamic weather document (src/domains/weather/documents.ts).

export const WEATHER = {
  wind: { fromDegTrue: 220, speedMps: 7, turbulenceMps: 5 },
  aloft: { at2000: { fromDegTrue: 255, speedMps: 16 }, at8000: { fromDegTrue: 260, speedMps: 30 } },
  visibilityM: 30000,
  fog: { keys: [{ atZuluMs: 1000, visibilityM: 600, thicknessM: 200 }] },
  clouds: { preset: 'Rain', baseM: 1000 },
  temperatureSeaLevelC: 11,
  qnhHpa: 1008,
};

export const DAY = {
  date: '2026-12-22',
  seed: 7,
  pattern: 'FRONTAL',
  source: 'AUTO',
  requestId: null,
  by: null,
  at: 1000,
  anchor: null,
  weather: WEATHER,
};

const table = '["weather"] = \n{\n\t["name"] = "SOURCE",\n}';
const fog = [{ zuluS: 1000, visibilityM: 600, thicknessM: 200 }];
const days = Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(2028, 0, 1 + i)).toISOString().slice(5, 10));

export const DOCUMENTS = {
  request: {
    id: 'r-1',
    kind: 'SET',
    weather: {
      wind: WEATHER.wind,
      clouds: { preset: 'Rain', baseM: 1000 },
      visibilityM: 5000,
      fog: { fromZ: '02:00', untilZ: '07:30', visibilityM: 800 },
      temperatureSeaLevelC: 11,
      qnhHpa: 1008,
    },
    start: { date: '2026-12-22', localTime: '23:25' },
  },
  plan: {
    restartHourZ: 6,
    nextStart: { realMs: 1, zuluMs: 1, utcOffsetHours: 3 },
    days: [DAY],
    next: null,
    usedRequestId: null,
    running: 'UNKNOWN',
  },
  forecast: {
    issuedAtZuluMs: 1000,
    amendedAtZuluMs: null,
    offsetMs: -34_500_000,
    untilZuluMs: 9000,
    segments: [{ fromZuluMs: 0, weather: WEATHER }],
    chances: [{ kind: 'PROB30', fromZuluMs: 2000, untilZuluMs: 3000, visibilityM: 800, thicknessM: 200 }],
    basis: 'a',
  },
  package: {
    version: 1,
    theater: 'Syria',
    restartHourZ: 6,
    utcOffsetHours: 3,
    sunset: Object.fromEntries(days.map((day) => [day, 62_700])),
    days: [{ date: '2026-12-22', requestId: null, anchor: null, table, fog }],
    request: null,
  },
  start: { at: 1000, date: '2026-12-22', requestId: null, requestAt: null, mode: 'PACKAGE', detail: '' },
  fields: { offsetMs: 0, atZuluMs: 1000, fields: { LTAG: { metar: 'METAR LTAG' } }, area: [] },
} as const;
