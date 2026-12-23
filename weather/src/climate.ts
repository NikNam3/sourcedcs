// The one tuning file: what the weather is like over Incirlik (theater Syria), by pattern and month. The shares it is
// tuned to are design §5's, between 15:00Z and 03:00Z real time over a year: 80 % VFR, 12 % MVFR, 6 % IFR, 2 % LIFR, more
// of it in winter. tests/climate.test.ts simulates ten years; change numbers here, run it, look at its table.
// Speeds are m/s, heights metres above sea level, temperatures °C at sea level.

export type Pattern = 'SETTLED' | 'FAIR' | 'UNSETTLED' | 'FRONTAL';
type Range = readonly [min: number, max: number];
/** A cloud preset (null: no clouds), how often, and its base; the preset's own allowed range still limits it. */
type CloudChoice = { preset: string | null; weight: number; baseM: Range };

export type PatternClimate = {
  next: Record<Pattern, number>; // how likely each pattern follows, before the season's say
  wind: { fromDegTrue: Range; speedMps: Range; gustMps: Range; gustChance: number };
  aloft: { at2000: Range; at8000: Range; veerDeg: Range }; // speeds in winter; summer's are half
  qnhHpa: Range;
  temperatureC: Range; // added to the month's
  clouds: readonly CloudChoice[];
};

/** How wintry each month is, January first: 0 is high summer. */
export const WINTER: readonly number[] = [1, 0.95, 0.85, 0.65, 0.4, 0.08, 0.03, 0.03, 0.15, 0.45, 0.8, 1];
/** The mean temperature of each month. */
export const TEMPERATURE_C: readonly number[] = [10, 11, 14, 18, 22, 26, 29, 29, 26, 22, 16, 11];
/** In summer the pressure over the plain is this much lower. */
export const SUMMER_QNH_HPA = -9;
/** Unsettled and frontal days follow this much more often in full winter than their number says, and this much less in summer. */
export const BAD_IN_WINTER = 2.1;
export const BAD_IN_SUMMER = 0.12;

const clear: Range = [2000, 2000];

export const PATTERNS: Record<Pattern, PatternClimate> = {
  SETTLED: {
    next: { SETTLED: 55, FAIR: 30, UNSETTLED: 12, FRONTAL: 3 },
    wind: { fromDegTrue: [10, 70], speedMps: [1, 4], gustMps: [0, 1.5], gustChance: 0 },
    aloft: { at2000: [3, 8], at8000: [10, 25], veerDeg: [-40, 40] },
    qnhHpa: [1018, 1027],
    temperatureC: [-3, 1],
    clouds: [
      { preset: null, weight: 50, baseM: clear },
      { preset: 'Preset1', weight: 35, baseM: [1500, 3500] },
      { preset: 'Preset2', weight: 15, baseM: [1500, 2500] },
    ],
  },
  FAIR: {
    next: { SETTLED: 25, FAIR: 40, UNSETTLED: 27, FRONTAL: 8 },
    wind: { fromDegTrue: [170, 250], speedMps: [3, 7], gustMps: [1, 3], gustChance: 0.1 },
    aloft: { at2000: [5, 11], at8000: [15, 32], veerDeg: [0, 50] },
    qnhHpa: [1013, 1020],
    temperatureC: [-1, 3],
    clouds: [
      { preset: 'Preset1', weight: 20, baseM: [1200, 3000] },
      { preset: 'Preset2', weight: 15, baseM: [1300, 2500] },
      { preset: 'Preset3', weight: 20, baseM: [900, 2400] },
      { preset: 'Preset4', weight: 15, baseM: [1300, 2500] },
      { preset: 'Preset5', weight: 15, baseM: [1300, 3000] },
      { preset: 'Preset8', weight: 8, baseM: [3800, 5000] },
      { preset: 'Preset12', weight: 7, baseM: [1700, 3000] },
    ],
  },
  UNSETTLED: {
    next: { SETTLED: 12, FAIR: 28, UNSETTLED: 33, FRONTAL: 27 },
    wind: { fromDegTrue: [180, 270], speedMps: [4, 9], gustMps: [5, 7], gustChance: 0.5 },
    aloft: { at2000: [9, 18], at8000: [20, 40], veerDeg: [10, 50] },
    qnhHpa: [1006, 1014],
    temperatureC: [-1, 2],
    clouds: [
      { preset: 'Preset7', weight: 14, baseM: [1700, 3000] },
      { preset: 'Preset10', weight: 14, baseM: [1300, 2500] },
      { preset: 'Preset13', weight: 12, baseM: [1700, 2800] },
      { preset: 'Preset15', weight: 10, baseM: [1000, 2500] },
      { preset: 'Preset16', weight: 10, baseM: [1300, 2500] },
      { preset: 'Preset22', weight: 24, baseM: [450, 1300] },
      { preset: 'Preset23', weight: 10, baseM: [850, 1600] },
      { preset: 'Preset24', weight: 10, baseM: [450, 1300] },
    ],
  },
  FRONTAL: {
    next: { SETTLED: 18, FAIR: 32, UNSETTLED: 35, FRONTAL: 15 },
    wind: { fromDegTrue: [190, 300], speedMps: [6, 11], gustMps: [5, 9], gustChance: 0.8 },
    aloft: { at2000: [14, 25], at8000: [30, 50], veerDeg: [0, 40] },
    qnhHpa: [998, 1008],
    temperatureC: [-4, 0],
    clouds: [
      { preset: 'RainyPreset1', weight: 10, baseM: [450, 1500] },
      { preset: 'RainyPreset2', weight: 8, baseM: [850, 1500] },
      { preset: 'RainyPreset3', weight: 10, baseM: [850, 1500] },
      { preset: 'RainyPreset4', weight: 13, baseM: [1300, 2200] },
      { preset: 'RainyPreset5', weight: 13, baseM: [1300, 2200] },
      { preset: 'RainyPreset6', weight: 13, baseM: [1300, 2200] },
      { preset: 'Preset25', weight: 12, baseM: [450, 1200] },
      { preset: 'Preset26', weight: 12, baseM: [450, 1200] },
      { preset: 'Preset18', weight: 16, baseM: [140, 380] },
      { preset: 'Preset19', weight: 16, baseM: [140, 380] },
    ],
  },
};

/** Fog that forms in a calm clear night and burns off in the morning; `chance` is full winter's. */
export const RADIATION_FOG = {
  patterns: ['SETTLED'] as readonly Pattern[],
  chance: 0.6,
  formsBeforeSunriseH: [1, 5] as Range,
  liftsAfterSunriseH: [1.5, 4] as Range,
  visibilityM: [200, 1400] as Range,
  thicknessM: [130, 280] as Range,
  windMps: [0.5, 2.5] as Range,
};
/** Mist, 3 to 6 SM, around sunrise. */
export const MIST = {
  patterns: ['SETTLED', 'FAIR', 'UNSETTLED'] as readonly Pattern[],
  chance: 0.36,
  formsBeforeSunriseH: [0, 4] as Range,
  liftsAfterSunriseH: [2, 7] as Range,
  visibilityM: [5000, 9500] as Range,
  thicknessM: [300, 700] as Range,
};
export const VISIBILITY_M: Range = [25_000, 80_000];

/** What the forecast gets wrong a day ahead (design §6); it shrinks to nothing as the time comes. */
export const FORECAST_ERROR = { fogMin: 90, windDeg: 20, windMps: 2, base: 0.2, fullAtH: 24 } as const;
/** How often a day's forecast names fog, or worse rain, that will not come. */
export const FALSE_ALARM = { fog: 0.35, rain: 0.4, prob30: 0.6 } as const;
