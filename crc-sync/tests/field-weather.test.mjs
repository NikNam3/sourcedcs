import { test } from 'node:test';
import assert from 'node:assert/strict';

const { observeField, reportableVisibility, reportableHeightFt } = await import('../src/sim/field-weather.js');

// sim.weather's value as the SOT answers it (sot/src/sim/weather/weather-tracker.ts).
const WEATHER = {
  missionId: 'm1',
  wind: { fromDegTrue: 270, speedMps: 5, turbulenceMps: 0 },
  visibilityM: 80000,
  fog: null,
  dust: null,
  temperatureSeaLevelC: 20,
  qnhHpa: 1013.25,
  sky: { state: 'OK', layers: [{ cover: 'BKN', baseM: 900, thicknessM: 300 }], precipitation: 'NONE' },
};
// A field 300 m up, where magnetic is true minus 5.
const FIELD = { elevM: 300, lat: 37, lon: 35 };
const magneticOf = (trueDeg) => (trueDeg - 5 + 360) % 360;

test('the wind is magnetic, in knots, and calm under 3 kt', () => {
  const o = observeField(WEATHER, FIELD, magneticOf);
  assert.deepEqual(o.wind, { calm: false, fromTrue: 270, fromMagnetic: 265, speedKt: 10, gustKt: null });
  const calm = observeField({ ...WEATHER, wind: { fromDegTrue: 90, speedMps: 1.2, turbulenceMps: 0 } }, FIELD, magneticOf);
  assert.deepEqual(calm.wind, { calm: true, fromTrue: 90, fromMagnetic: 85, speedKt: 2, gustKt: null });
});

test('a wind from north is 360, never 000 (true and magnetic)', () => {
  const from = (fromDegTrue) => observeField({ ...WEATHER, wind: { fromDegTrue, speedMps: 5, turbulenceMps: 0 } }, FIELD, magneticOf).wind;
  assert.equal(from(5).fromMagnetic, 360);
  assert.equal(from(4.6).fromMagnetic, 360); // 359.6 rounds up to north
  assert.equal(from(0).fromTrue, 360);
  assert.equal(from(6).fromMagnetic, 1);
});

test('a gust is reported only when its peak is 10 kt or more above the mean', () => {
  const gusts = (turbulenceMps) => observeField({ ...WEATHER, wind: { fromDegTrue: 270, speedMps: 5, turbulenceMps } }, FIELD, magneticOf).wind.gustKt;
  assert.equal(gusts(4), null);
  assert.equal(gusts(6), 21);
});

test('an unknown variation leaves the magnetic wind unknown, never the true one in its place', () => {
  const o = observeField(WEATHER, FIELD, () => null);
  assert.equal(o.wind.fromMagnetic, null);
  assert.equal(o.wind.fromTrue, 270);
});

test('temperature at the field elevation, altimeter in inches truncated, QNH and QFE in hPa', () => {
  const o = observeField(WEATHER, FIELD, magneticOf);
  assert.equal(o.temperatureC, 18);
  assert.equal(o.altimeterInHg, 29.92);
  assert.equal(o.qnhHpa, 1013);
  assert.equal(o.qfeHpa, 977);
});

test('the sky: heights above the field, rounded as a METAR does, and the ceiling is the lowest BKN or OVC', () => {
  const sky = (layers) => observeField({ ...WEATHER, sky: { state: 'OK', layers, precipitation: 'NONE' } }, FIELD, magneticOf).sky;
  assert.deepEqual(sky([]), { state: 'OK', clear: true, obscured: false, layers: [], ceilingFt: null });
  assert.deepEqual(sky([
    { cover: 'SCT', baseM: 900, thicknessM: 300 },
    { cover: 'OVC', baseM: 3000, thicknessM: 500 },
  ]), { state: 'OK', clear: false, obscured: false, layers: [{ cover: 'SCT', heightFt: 2000 }, { cover: 'OVC', heightFt: 9000 }], ceilingFt: 9000 });
  assert.deepEqual(sky([{ cover: 'FEW', baseM: 100, thicknessM: 100 }]).layers, [], 'a layer below the field is not in its sky');
});

test('a field inside a BKN or OVC layer is in cloud: sky obscured, visibility under a quarter mile', () => {
  const o = observeField({ ...WEATHER, sky: { state: 'OK', layers: [{ cover: 'OVC', baseM: 250, thicknessM: 400 }], precipitation: 'NONE' } }, FIELD, magneticOf);
  assert.deepEqual(o.sky, { state: 'OK', clear: false, obscured: true, layers: [], ceilingFt: 0 });
  assert.deepEqual(o.visibility, { sm: 0.25, less: true });
});

test('fog covers a field below its top; under 5/8 mile it is fog, above it mist', () => {
  const at = (fog) => observeField({ ...WEATHER, fog }, FIELD, magneticOf);
  assert.deepEqual(at({ visibilityM: 800, thicknessM: 500 }).visibility, { sm: 0.25, less: false });
  assert.deepEqual(at({ visibilityM: 800, thicknessM: 500 }).presentWeather, ['FOG']);
  assert.deepEqual(at({ visibilityM: 3000, thicknessM: 500 }).presentWeather, ['MIST']);
  assert.deepEqual(at({ visibilityM: 800, thicknessM: 200 }).presentWeather, [], 'the field is above the fog');
  assert.deepEqual(at({ visibilityM: 800, thicknessM: 200 }).visibility, { sm: 10, less: false });
});

test('fog or dust is present weather only while it brings the visibility under 7 SM (FMH-1 8.3.4)', () => {
  const fog = (visibilityM) => observeField({ ...WEATHER, fog: { visibilityM, thicknessM: 500 } }, FIELD, magneticOf);
  assert.deepEqual(fog(11_000).presentWeather, ['MIST'], '6.8 SM');
  assert.deepEqual(fog(12_000).presentWeather, [], '7.5 SM: reported as visibility 7, no obscuration');
  assert.deepEqual(fog(27_000).presentWeather, []);
  const dust = observeField({ ...WEATHER, dust: { visibilityM: 20_000 } }, FIELD, magneticOf);
  assert.deepEqual(dust.presentWeather, []);
});

test('dust and precipitation are present weather; dust brings the visibility down', () => {
  const o = observeField({ ...WEATHER, dust: { visibilityM: 2000 }, sky: { ...WEATHER.sky, precipitation: 'RAIN' } }, FIELD, magneticOf);
  assert.deepEqual(o.presentWeather, ['RAIN', 'DUST']);
  assert.deepEqual(o.visibility, { sm: 1, less: false });
});

test('an unknown sky stays unknown', () => {
  const o = observeField({ ...WEATHER, sky: { state: 'UNKNOWN', reason: 'NO_PRESET_RECORD', preset: 'Preset7' } }, FIELD, magneticOf);
  assert.deepEqual(o.sky, { state: 'UNKNOWN', reason: 'NO_PRESET_RECORD', preset: 'Preset7' });
  assert.deepEqual(o.presentWeather, []);
});

test('visibility rounds down to a reportable value; a height to the nearest of its band, a tie down (FMH-1)', () => {
  assert.deepEqual(reportableVisibility(100), { sm: 0.25, less: true });
  assert.deepEqual(reportableVisibility(1609.344 * 2.9), { sm: 2.75, less: false });
  assert.deepEqual(reportableVisibility(1609.344 * 3.5), { sm: 3, less: false });
  assert.deepEqual(reportableVisibility(80000), { sm: 10, less: false });
  assert.equal(reportableHeightFt(4949), 4900);
  assert.equal(reportableHeightFt(7400), 7500);
  assert.equal(reportableHeightFt(7250), 7000);
  assert.equal(reportableHeightFt(12900), 13000);
});
