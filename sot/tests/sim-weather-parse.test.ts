import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseMissionWeather } from '../src/sim/weather/mission-weather.ts';
import { resolveSky } from '../src/sim/weather/sky.ts';
import { RAW } from './helpers/mission-weather.ts';

test('a mission weather reads into SI units, the wind as the direction it blows from, true', () => {
  const r = parseMissionWeather(RAW);
  assert.ok(r.ok);
  assert.deepEqual(r.value, {
    wind: { fromDegTrue: 270, speedMps: 5, turbulenceMps: 2 },
    visibilityM: 80000,
    fog: null,
    dust: null,
    clouds: { preset: null, baseM: 900, thicknessM: 300, density: 6, precipitation: 'RAIN' },
    temperatureSeaLevelC: 20,
    qnhHpa: 1013.25,
  });
});

test('the wind direction wraps: blowing to 270 comes from 090', () => {
  const r = parseMissionWeather({ ...RAW, wind: { atGround: { speed: 3, dir: 270 } } });
  assert.ok(r.ok);
  assert.equal(r.value.wind.fromDegTrue, 90);
});

test('fog and dust are read only when they are switched on', () => {
  const r = parseMissionWeather({
    ...RAW,
    enable_fog: true,
    fog: { thickness: 150, visibility: 800 },
    enable_dust: true,
    dust_density: 2000,
  });
  assert.ok(r.ok);
  assert.deepEqual(r.value.fog, { visibilityM: 800, thicknessM: 150 });
  assert.deepEqual(r.value.dust, { visibilityM: 2000 });
});

test('a preset names the preset and keeps the mission base', () => {
  const r = parseMissionWeather({ ...RAW, clouds: { base: 1200, preset: 'Preset7', thickness: 200, density: 0 } });
  assert.ok(r.ok);
  assert.deepEqual(r.value.clouds, { preset: 'Preset7', baseM: 1200 });
});

test('a weather missing a field the SOT reads is refused with the field, never defaulted', () => {
  for (const [field, raw] of [
    ['wind.atGround', { ...RAW, wind: {} }],
    ['qnh', { ...RAW, qnh: undefined }],
    ['season.temperature', { ...RAW, season: {} }],
    ['visibility.distance', { ...RAW, visibility: null }],
    ['groundTurbulence', { ...RAW, groundTurbulence: 'x' }],
    ['clouds.base', { ...RAW, clouds: {} }],
    ['clouds.iprecptns', { ...RAW, clouds: { base: 900, thickness: 300, density: 6 } }],
  ] as const) {
    const r = parseMissionWeather(raw);
    assert.ok(!r.ok, field);
    assert.ok(r.detail.includes(field), `${field}: ${r.detail}`);
  }
  assert.equal(parseMissionWeather(null).ok, false);
});

test('a legacy sky maps the density to a cover, and density 0 is a clear sky', () => {
  const sky = (density: number) =>
    resolveSky({ preset: null, baseM: 900, thicknessM: 300, density, precipitation: 'NONE' }, new Map());
  assert.deepEqual(sky(0), { state: 'OK', layers: [], precipitation: 'NONE' });
  assert.deepEqual(sky(2), {
    state: 'OK',
    layers: [{ cover: 'FEW', baseM: 900, thicknessM: 300 }],
    precipitation: 'NONE',
  });
  const cover = (density: number) => {
    const s = sky(density);
    return s.state === 'OK' ? s.layers[0]?.cover : s.state;
  };
  assert.deepEqual([cover(4), cover(7), cover(10)], ['SCT', 'BKN', 'OVC']);
});

test('a preset sky comes from its record, offset from the mission base; no record is unknown', () => {
  const presets = new Map([
    [
      'Preset7',
      {
        layers: [
          { cover: 'SCT' as const, baseOffsetM: 0, thicknessM: 400 },
          { cover: 'BKN' as const, baseOffsetM: 2000, thicknessM: 600 },
        ],
        precipitation: 'NONE' as const,
      },
    ],
  ]);
  assert.deepEqual(resolveSky({ preset: 'Preset7', baseM: 1200 }, presets), {
    state: 'OK',
    layers: [
      { cover: 'SCT', baseM: 1200, thicknessM: 400 },
      { cover: 'BKN', baseM: 3200, thicknessM: 600 },
    ],
    precipitation: 'NONE',
  });
  assert.deepEqual(resolveSky({ preset: 'Preset9', baseM: 1200 }, presets), {
    state: 'UNKNOWN',
    reason: 'NO_PRESET_RECORD',
    preset: 'Preset9',
  });
});
