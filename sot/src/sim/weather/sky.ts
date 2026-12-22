// The mission's sky as layers (V26-PLAN-4A step 2, ADR 0188). The older clouds are one layer whose density (0-10)
// gives the cover; a preset's layers are its weather.cloud-presets record, offset from the mission's cloud base. A
// preset with no record is UNKNOWN, never guessed: the ATIS stays off the air until admin sends the record. Heights are
// metres above mean sea level.

import type { CloudPreset, Cover, Precipitation } from '../../domains/weather/validate.ts';
import type { MissionClouds } from './mission-weather.ts';

export type SkyLayer = { cover: Cover; baseM: number; thicknessM: number };
export type Sky =
  | { state: 'OK'; layers: SkyLayer[]; precipitation: Precipitation }
  | { state: 'UNKNOWN'; reason: 'NO_PRESET_RECORD'; preset: string };

/** The older clouds' density in eighths of the sky, as the cover a METAR names (0 is no cloud). */
function coverOf(density: number): Cover | null {
  if (density <= 0) return null;
  if (density <= 2) return 'FEW';
  if (density <= 4) return 'SCT';
  if (density <= 7) return 'BKN';
  return 'OVC';
}

/** The visibility in the preset's rain, or null: no preset, no record, or a record that gives none. */
function presetVisibilityM(clouds: MissionClouds, presets: ReadonlyMap<string, CloudPreset>): number | null {
  return clouds.preset === null ? null : (presets.get(clouds.preset)?.visibilityM ?? null);
}

export function resolveSky(clouds: MissionClouds, presets: ReadonlyMap<string, CloudPreset>): Sky {
  if (clouds.preset === null) {
    const cover = coverOf(clouds.density);
    const layers = cover === null ? [] : [{ cover, baseM: clouds.baseM, thicknessM: clouds.thicknessM }];
    return { state: 'OK', layers, precipitation: clouds.precipitation };
  }
  const record = presets.get(clouds.preset);
  if (record === undefined) return { state: 'UNKNOWN', reason: 'NO_PRESET_RECORD', preset: clouds.preset };
  return {
    state: 'OK',
    layers: record.layers.map((layer) => ({
      cover: layer.cover,
      baseM: clouds.baseM + layer.baseOffsetM,
      thicknessM: layer.thicknessM,
    })),
    precipitation: record.precipitation,
  };
}

/** A weather's sky, and its visibility no better than the preset's rain leaves; no clouds at all is a clear sky. */
export function skyAndVisibility(
  clouds: MissionClouds | null,
  visibilityM: number,
  presets: ReadonlyMap<string, CloudPreset>,
): { sky: Sky; visibilityM: number } {
  if (clouds === null) return { sky: { state: 'OK', layers: [], precipitation: 'NONE' }, visibilityM };
  const inRain = presetVisibilityM(clouds, presets) ?? Infinity;
  return { sky: resolveSky(clouds, presets), visibilityM: Math.min(visibilityM, inRain) };
}
