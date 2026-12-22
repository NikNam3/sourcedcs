// A weather as the lines inside a DCS mission's ["weather"] table, without its fog, which the DCS machine adds: it is
// counted from the start. The names are DCS's mission format as the SOT reads it (sot/src/sim/weather/mission-weather.ts,
// whose parser reads these lines back in tests/mission-table.test.ts): a wind's `dir` is where it blows to, the
// pressure is in mmHg, and the older fog, dust and cloud fields are there and off, since DCS expects them.

import type { Weather, Wind } from './types.ts';

const HPA_PER_MMHG = 1.333223874;

type Value = number | string | boolean | { [key: string]: Value };

function lua(value: Value, indent: string): string {
  if (typeof value === 'number') return String(Number(value.toFixed(3)));
  if (typeof value !== 'object') return JSON.stringify(value);
  const inner = Object.entries(value).map(([key, one]) => `${indent}\t["${key}"] = ${lua(one, `${indent}\t`)},\n`);
  return `{\n${inner.join('')}${indent}}`;
}

const blowingTo = ({ fromDegTrue, speedMps }: Wind) => ({ speed: speedMps, dir: (fromDegTrue + 180) % 360 });

export function missionTable(weather: Weather): string {
  const { wind, aloft, clouds } = weather;
  const fields: Record<string, Value> = {
    name: 'SOURCE',
    atmosphere_type: 0,
    type_weather: 0,
    modifiedTime: true,
    cyclones: {},
    halo: { preset: 'auto' },
    season: { temperature: weather.temperatureSeaLevelC },
    qnh: weather.qnhHpa / HPA_PER_MMHG,
    wind: { atGround: blowingTo(wind), at2000: blowingTo(aloft.at2000), at8000: blowingTo(aloft.at8000) },
    groundTurbulence: wind.turbulenceMps,
    visibility: { distance: weather.visibilityM },
    clouds: {
      thickness: 200,
      density: 0,
      base: clouds?.baseM ?? 2000,
      iprecptns: 0,
      ...(clouds === null ? {} : { preset: clouds.preset }),
    },
    enable_fog: false,
    fog: { thickness: 0, visibility: 0 },
    enable_dust: false,
    dust_density: 0,
  };
  return Object.entries(fields)
    .map(([key, value]) => `\t\t["${key}"] = ${lua(value, '\t\t')},\n`)
    .join('');
}
