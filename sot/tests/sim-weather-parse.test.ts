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
    windsAloft: [
      { altM: 2000, fromDegTrue: 280, speedMps: 10 },
      { altM: 8000, fromDegTrue: 300, speedMps: 20 },
    ],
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
  assert.equal(r.value.windsAloft, null, 'a mission without winds aloft is read all the same');
});

// env.mission's date and start_time: 27 August 2026, 07:00 local (the server's STT_v21.2.7 mission).
const START = { date: { Day: 27, Year: 2026, Month: 8 }, start_time: 25200 };
const START_LOCAL_MS = Date.UTC(2026, 7, 27, 7, 0, 0);

test('the older fog and dust are read only when they are switched on; the fog is one key at the start', () => {
  const r = parseMissionWeather(
    { ...RAW, enable_fog: true, fog: { thickness: 150, visibility: 800 }, enable_dust: true, dust_density: 2000 },
    START,
  );
  assert.ok(r.ok);
  assert.deepEqual(r.value.fog, { keys: [{ atLocalMs: START_LOCAL_MS, visibilityM: 800, thicknessM: 150 }] });
  assert.deepEqual(r.value.dust, { visibilityM: 2000 });
});

test("the editor's manual fog (fog2 mode 4) is its keys in time order, each dated from the mission's start", () => {
  const manual = [
    { thickness: 260, time: 1200, visibility: 27000 },
    { thickness: 310, time: 0, visibility: 12000 },
    { thickness: 0, time: 4800, visibility: 100000 },
  ];
  const r = parseMissionWeather({ ...RAW, fog2: { mode: 4, manual } }, START);
  assert.ok(r.ok);
  assert.deepEqual(r.value.fog, {
    keys: [
      { atLocalMs: START_LOCAL_MS, visibilityM: 12000, thicknessM: 310 },
      { atLocalMs: START_LOCAL_MS + 1_200_000, visibilityM: 27000, thicknessM: 260 },
      { atLocalMs: START_LOCAL_MS + 4_800_000, visibilityM: 100000, thicknessM: 0 },
    ],
  });
});

test('a fog2 mode with no keys (1 off, 2) is no fog, unless the older fog is on; manual fog wins over the older', () => {
  for (const mode of [1, 2]) {
    const r = parseMissionWeather({ ...RAW, fog2: { mode } }, START);
    assert.ok(r.ok);
    assert.equal(r.value.fog, null, `mode ${String(mode)}`);
  }
  const older = parseMissionWeather(
    { ...RAW, fog2: { mode: 2 }, enable_fog: true, fog: { thickness: 100, visibility: 500 } },
    START,
  );
  assert.ok(older.ok);
  assert.equal(older.value.fog?.keys[0]?.visibilityM, 500);
  const both = parseMissionWeather(
    {
      ...RAW,
      enable_fog: true,
      fog: { thickness: 100, visibility: 500 },
      fog2: { mode: 4, manual: [{ thickness: 50, time: 0, visibility: 3000 }] },
    },
    START,
  );
  assert.ok(both.ok);
  assert.equal(both.value.fog?.keys[0]?.visibilityM, 3000);
});

test('a fog whose keys or start cannot be read is refused with the field', () => {
  for (const [field, raw, start] of [
    ['fog2.manual', { ...RAW, fog2: { mode: 4 } }, START],
    ['fog2.manual', { ...RAW, fog2: { mode: 4, manual: [] } }, START],
    ['fog2.manual[0].visibility', { ...RAW, fog2: { mode: 4, manual: [{ time: 0, thickness: 10 }] } }, START],
    [
      'fog2.manual[1].time',
      {
        ...RAW,
        fog2: {
          mode: 4,
          manual: [
            { time: 0, thickness: 10, visibility: 9 },
            { thickness: 1, visibility: 2 },
          ],
        },
      },
      START,
    ],
    [
      'start_time',
      { ...RAW, fog2: { mode: 4, manual: [{ time: 0, thickness: 10, visibility: 9 }] } },
      { date: START.date },
    ],
    ['date.Year', { ...RAW, enable_fog: true, fog: { thickness: 1, visibility: 2 } }, undefined],
  ] as const) {
    const r = parseMissionWeather(raw, start);
    assert.ok(!r.ok, field);
    assert.ok(r.detail.includes(field), `${field}: ${r.detail}`);
  }
});

test('a mission without fog needs no start', () => {
  assert.ok(parseMissionWeather(RAW).ok);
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
