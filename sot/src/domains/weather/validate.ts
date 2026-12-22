// A cloud preset record's check (V26-PLAN-4A step 2). The key is the preset's name as the mission names it
// (`clouds.preset`, Preset7, RainyPreset1). The record is what the preset puts in the sky, relative to the mission's
// cloud base: each layer's cover, its base above the mission's base and its thickness, plus the precipitation.
// Optional, in metres: the visibility DCS gives in the preset's rain, and the lowest and highest cloud base DCS allows
// with the preset (both or neither). No other keys; the record is rebuilt from the checked fields.

export const COVERS = ['FEW', 'SCT', 'BKN', 'OVC'] as const;
export const PRECIPITATIONS = ['NONE', 'RAIN', 'THUNDERSTORM', 'SNOW', 'SNOWSTORM'] as const;

export type Cover = (typeof COVERS)[number];
export type Precipitation = (typeof PRECIPITATIONS)[number];
export type PresetLayer = { cover: Cover; baseOffsetM: number; thicknessM: number };
export type CloudPreset = {
  layers: PresetLayer[];
  precipitation: Precipitation;
  visibilityM?: number;
  baseMinM?: number;
  baseMaxM?: number;
};

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

const PRESET_KEY = /^[A-Za-z][A-Za-z0-9_]*$/;
const PRESET_KEYS = ['layers', 'precipitation', 'visibilityM', 'baseMinM', 'baseMaxM'];
const LAYER_KEYS = ['cover', 'baseOffsetM', 'thicknessM'];
// No DCS preset has more; a longer list is a typo, not a sky.
const MAX_LAYERS = 6;

function fail(detail: string): { ok: false; detail: string } {
  return { ok: false, detail };
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return list.includes(value as T);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unknownKey(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  return Object.keys(record).find((name) => !keys.includes(name));
}

function checkLayer(layer: unknown, at: string): Checked<PresetLayer> {
  if (!isObject(layer)) return fail(`${at} must be an object`);
  const extra = unknownKey(layer, LAYER_KEYS);
  if (extra !== undefined) return fail(`${at} has an unknown key ${extra}`);
  if (!isOneOf(COVERS, layer.cover)) return fail(`${at}.cover must be one of ${COVERS.join(', ')}`);
  const { baseOffsetM, thicknessM } = layer;
  if (typeof baseOffsetM !== 'number' || !Number.isFinite(baseOffsetM) || baseOffsetM < 0) {
    return fail(`${at}.baseOffsetM must be metres at or above the mission's cloud base`);
  }
  if (typeof thicknessM !== 'number' || !Number.isFinite(thicknessM) || thicknessM <= 0) {
    return fail(`${at}.thicknessM must be metres above zero`);
  }
  return { ok: true, value: { cover: layer.cover, baseOffsetM, thicknessM } };
}

const isMetres = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The optional fields, each left out when the record does not give it. */
function checkOptional(
  record: Record<string, unknown>,
): Checked<Pick<CloudPreset, 'visibilityM' | 'baseMinM' | 'baseMaxM'>> {
  const { visibilityM, baseMinM, baseMaxM } = record;
  if (visibilityM !== undefined && !(isMetres(visibilityM) && visibilityM > 0)) {
    return fail('visibilityM must be metres above zero');
  }
  const visibility = visibilityM === undefined ? {} : { visibilityM };
  if (baseMinM === undefined && baseMaxM === undefined) return { ok: true, value: visibility };
  if (!isMetres(baseMinM) || !isMetres(baseMaxM) || baseMinM > baseMaxM) {
    return fail('baseMinM and baseMaxM must both be metres, the lowest base first');
  }
  return { ok: true, value: { ...visibility, baseMinM, baseMaxM } };
}

export function validatePreset(key: string, record: Record<string, unknown>): Checked<CloudPreset> {
  if (!PRESET_KEY.test(key)) return fail('key must be the preset name as the mission names it (Preset7)');
  const extra = unknownKey(record, PRESET_KEYS);
  if (extra !== undefined) return fail(`record has an unknown key ${extra}`);
  const { layers } = record;
  if (!Array.isArray(layers) || layers.length === 0 || layers.length > MAX_LAYERS) {
    return fail(`layers must be a list of 1 to ${String(MAX_LAYERS)} layers`);
  }
  const checked: PresetLayer[] = [];
  for (const [i, layer] of layers.entries()) {
    const one = checkLayer(layer, `layers[${String(i)}]`);
    if (!one.ok) return one;
    checked.push(one.value);
  }
  if (checked.some((layer, i) => i > 0 && layer.baseOffsetM < (checked[i - 1]?.baseOffsetM ?? 0))) {
    return fail('layers must be listed lowest first');
  }
  if (!isOneOf(PRECIPITATIONS, record.precipitation)) {
    return fail(`precipitation must be one of ${PRECIPITATIONS.join(', ')}`);
  }
  const optional = checkOptional(record);
  if (!optional.ok) return optional;
  return { ok: true, value: { layers: checked, precipitation: record.precipitation, ...optional.value } };
}
