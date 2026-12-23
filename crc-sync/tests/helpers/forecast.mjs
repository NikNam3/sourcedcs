// A forecast as the SOT answers weather.forecast (sot/src/domains/weather/documents.ts), for the reports' tests: fog that
// lifts between 07:00Z and 08:00Z on 22 December, and a front with rain at 20:25Z.
export const z = (text) => Date.parse(`2026-12-${text}:00Z`);
export const FIELD = { elevM: 73, lat: 37.002, lon: 35.426 };

const sky = (layers, precipitation = 'NONE') => ({ state: 'OK', precipitation, layers: layers.map(([cover, baseM, thicknessM]) => ({ cover, baseM, thicknessM })) });
export const NIGHT = {
  wind: { fromDegTrue: 40, speedMps: 2.1, turbulenceMps: 0 },
  aloft: { at2000: { fromDegTrue: 60, speedMps: 6.2 }, at8000: { fromDegTrue: 300, speedMps: 18 } },
  visibilityM: 40_000, temperatureSeaLevelC: 6.5, qnhHpa: 1016.7, sky: sky([['SCT', 1445, 400]]),
  fog: { keys: [
    { atZuluMs: z('22T02:00'), visibilityM: 850, thicknessM: 200 }, { atZuluMs: z('22T07:00'), visibilityM: 850, thicknessM: 200 },
    { atZuluMs: z('22T08:00'), visibilityM: 20_000, thicknessM: 200 }, { atZuluMs: z('22T08:10'), visibilityM: 20_000, thicknessM: 0 }] },
};
export const FRONT = {
  ...NIGHT, wind: { fromDegTrue: 268, speedMps: 7.2, turbulenceMps: 5.4 }, visibilityM: 5000, fog: null, qnhHpa: 1008.6,
  sky: sky([['BKN', 835, 1000], ['OVC', 1900, 2600]], 'RAIN'),
};
export const forecast = (over = {}) => ({
  issuedAtZuluMs: z('22T06:00'), amendedAtZuluMs: null, offsetMs: -34_500_000, untilZuluMs: z('24T20:25'),
  segments: [{ fromZuluMs: z('22T06:00'), weather: NIGHT }, { fromZuluMs: z('22T20:25'), weather: FRONT }],
  chances: [{ kind: 'PROB30', fromZuluMs: z('23T03:10'), untilZuluMs: z('23T05:40'), visibilityM: 2500, thicknessM: 400 }],
  basis: '', ...over,
});
export const source = (over) => ({ forecast: forecast(over), simWeather: null });
