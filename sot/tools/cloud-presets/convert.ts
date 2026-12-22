// DCS's cloud presets (Config/Effects/clouds.lua, `clouds.presets`) as weather.cloud-presets records (ADR 0188; the
// human, 2026-12-21: "just report what DCS gives you, we'll refine later"). Pure.
//   which      every preset with visibleInGUI = true: the ones a mission maker can pick
//   layers     every layer with a coverage above 0 (an empty layer is no cloud), lowest first
//   base       the mission's clouds.base is the bottom of the preset's first layer, the whole stack moving with it, so
//              each layer's baseOffsetM is its altitudeMin less the first layer's (Preset9 at base 2600 m: 8,500 ft,
//              DCS's own "BKN 7.5/10"; the visible bottom on the server was near 9,500 ft, to be refined later)
//   thickness  altitudeMax less altitudeMin
//   cover      from the layer's coverage (0 to 1): below 0.40 FEW, below 0.47 SCT, below 0.65 BKN, else OVC. Set so
//              that it agrees with DCS's own METAR words where they agree with each other; DCS names two layers of one
//              coverage differently (Preset12), so its words cannot be the rule.
//   rain       precipitationPower above 0 is RAIN, else NONE (DCS has no other kind in a preset)
//   visibility only with rain, which DCS draws with less of it: the middle of the title's "VIS 3-5KM", 5,000 m when the
//              title gives none (to be checked by hand on the server)
//   base range presetAltMin and presetAltMax, the lowest and highest clouds.base DCS allows with the preset
// A preset this cannot read, or a layer below the first, is a fault naming it; the caller sends nothing then.

import type { LuaValue } from './lua-table.ts';
import type { CloudPreset, Cover, PresetLayer } from '../../src/domains/weather/validate.ts';

const COVER_FROM: readonly { below: number; cover: Cover }[] = [
  { below: 0.4, cover: 'FEW' },
  { below: 0.47, cover: 'SCT' },
  { below: 0.65, cover: 'BKN' },
  { below: Infinity, cover: 'OVC' },
];

const TITLE_VISIBILITY = /VIS (\d+)-(\d+)KM/;
const RAIN_VISIBILITY_M = 5000;

type Obj = { [key: string]: LuaValue };
const isObj = (v: LuaValue | undefined): v is Obj => typeof v === 'object' && !Array.isArray(v);

export function coverOf(coverage: number): Cover {
  return (COVER_FROM.find((c) => coverage < c.below) ?? { cover: 'OVC' as const }).cover;
}

function num(obj: Obj, key: string, at: string): number {
  const v = obj[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${at}.${key} must be a number`);
  return v;
}

function rainVisibilityM(title: LuaValue | undefined): number {
  const [, from, to] = TITLE_VISIBILITY.exec(typeof title === 'string' ? title : '') ?? [];
  return from === undefined || to === undefined ? RAIN_VISIBILITY_M : ((Number(from) + Number(to)) / 2) * 1000;
}

function convertPreset(name: string, preset: Obj): CloudPreset {
  const layers = preset['layers'];
  if (!Array.isArray(layers) || layers.length === 0) throw new Error(`${name}.layers must be a list`);
  const read = layers.map((layer, i) => {
    const at = `${name}.layers[${String(i + 1)}]`;
    if (!isObj(layer)) throw new Error(`${at} must be a table`);
    return {
      min: num(layer, 'altitudeMin', at),
      max: num(layer, 'altitudeMax', at),
      coverage: num(layer, 'coverage', at),
      at,
    };
  });
  const base = read[0]?.min ?? 0;
  const kept: PresetLayer[] = read
    .filter((l) => l.coverage > 0)
    .map((l) => {
      if (l.min < base) throw new Error(`${l.at} is below the first layer, which the mission's base moves`);
      if (l.max <= l.min) throw new Error(`${l.at} has no thickness`);
      return { cover: coverOf(l.coverage), baseOffsetM: l.min - base, thicknessM: l.max - l.min };
    })
    .sort((a, b) => a.baseOffsetM - b.baseOffsetM);
  if (kept.length === 0) throw new Error(`${name} has no layer with any cloud`);
  const rain = num(preset, 'precipitationPower', name) > 0;
  return {
    layers: kept,
    precipitation: rain ? 'RAIN' : 'NONE',
    ...(rain ? { visibilityM: rainVisibilityM(preset['readableName']) } : {}),
    baseMinM: num(preset, 'presetAltMin', name),
    baseMaxM: num(preset, 'presetAltMax', name),
  };
}

/** The records by preset name, in name order, and the faults (each a preset that could not be read). */
export function convertPresets(clouds: LuaValue): { records: Record<string, CloudPreset>; faults: string[] } {
  const presets = isObj(clouds) ? clouds['presets'] : undefined;
  if (!isObj(presets)) return { records: {}, faults: ['clouds.presets is missing'] };
  const records: Record<string, CloudPreset> = {};
  const faults: string[] = [];
  for (const name of Object.keys(presets).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
    const preset = presets[name];
    if (!isObj(preset) || preset['visibleInGUI'] !== true) continue;
    try {
      records[name] = convertPreset(name, preset);
    } catch (error) {
      faults.push(error instanceof Error ? error.message : String(error));
    }
  }
  return { records, faults };
}
