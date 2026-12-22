import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseMissionWeather } from '../../sot/src/sim/weather/mission-weather.ts';
import { readLuaAssignment } from '../../sot/tools/cloud-presets/lua-table.ts';
import { makeWeather } from '../src/day.ts';
import { missionTable } from '../src/mission-table.ts';
import { addDays } from '../src/time.ts';
import { PRESETS } from './helpers.ts';

const near = (a: number, b: number, by: number, what: string): void => {
  assert.ok(Math.abs(a - b) <= by, `${what}: ${String(a)} and ${String(b)}`);
};

test("a year of days reads back through the SOT's own parser", () => {
  for (let i = 0; i < 365; i++) {
    const { weather } = makeWeather(i, addDays('2026-01-01', i), '', PRESETS);
    const lua = readLuaAssignment(`weather = {\n${missionTable(weather)}}`, 'weather');
    const read = parseMissionWeather(lua);
    assert.ok(read.ok, JSON.stringify(read));
    const { value } = read;
    near(value.wind.fromDegTrue, weather.wind.fromDegTrue, 0.01, 'wind from');
    near(value.wind.speedMps, weather.wind.speedMps, 0.01, 'wind speed');
    near(value.wind.turbulenceMps, weather.wind.turbulenceMps, 0.01, 'gusts');
    for (const level of ['at2000', 'at8000'] as const) {
      near(value.aloft[level].fromDegTrue, weather.aloft[level].fromDegTrue, 0.01, level);
      near(value.aloft[level].speedMps, weather.aloft[level].speedMps, 0.01, level);
    }
    near(value.qnhHpa, weather.qnhHpa, 0.01, 'QNH');
    assert.equal(value.temperatureSeaLevelC, weather.temperatureSeaLevelC);
    assert.equal(value.visibilityM, weather.visibilityM);
    assert.equal(value.fog, null);
    if (weather.clouds === null) assert.ok(value.clouds.preset === null && value.clouds.density === 0);
    else assert.deepEqual(value.clouds, weather.clouds);
  }
});
