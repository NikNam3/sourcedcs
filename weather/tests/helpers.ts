// The cloud presets as DCS ships them (sot/tools/cloud-presets/shipped.json) and flying categories for the tests.

import { readFileSync } from 'node:fs';

import type { Preset, Presets, Weather } from '../src/types.ts';

const shipped = new URL('../../sot/tools/cloud-presets/shipped.json', import.meta.url);
export const PRESETS: Presets = new Map(
  Object.entries(JSON.parse(readFileSync(shipped, 'utf8')) as Record<string, Preset>),
);

const ELEVATION_M = 73;
const FT = 3.28084;
const SM = 1609.344;

/** The fog's visibility at a moment, sliding between its keys as DCS does; none below its top is Infinity. */
export function fogVisibility(weather: Weather, at: number): number {
  const keys = weather.fog?.keys ?? [];
  const i = keys.findIndex((key) => key.atZuluMs > at);
  const [a, b] = [keys[i - 1] ?? keys.at(i === 0 ? 0 : -1), keys[i] ?? keys.at(-1)];
  if (a === undefined || b === undefined) return Infinity;
  const f = a === b ? 0 : (at - a.atZuluMs) / (b.atZuluMs - a.atZuluMs);
  const thickness = a.thicknessM + f * (b.thicknessM - a.thicknessM);
  return thickness > ELEVATION_M ? a.visibilityM + f * (b.visibilityM - a.visibilityM) : Infinity;
}

export type Category = 'VFR' | 'MVFR' | 'IFR' | 'LIFR';
export function categoryOf(weather: Weather, at: number): Category {
  const layers = weather.clouds === null ? [] : (PRESETS.get(weather.clouds.preset)?.layers ?? []);
  const ceilings = layers
    .filter(({ cover }) => cover === 'BKN' || cover === 'OVC')
    .map(({ baseOffsetM }) => ((weather.clouds?.baseM ?? 0) + baseOffsetM - ELEVATION_M) * FT);
  const ceiling = Math.min(...ceilings, Infinity);
  const sm = Math.min(weather.visibilityM, fogVisibility(weather, at)) / SM;
  if (ceiling < 500 || sm < 1) return 'LIFR';
  if (ceiling < 1000 || sm < 3) return 'IFR';
  return ceiling <= 3000 || sm <= 5 ? 'MVFR' : 'VFR';
}
