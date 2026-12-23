// A chart record's checks (docs/adr/0202). The key is <theater>/<name>. The GeoJSON is a FeatureCollection whose features
// have a `type` the chart's kind knows, on the geometry that type has, a `name`, and where it helps `limits` (as printed)
// and a `source` of their own: one airfield mixes shapes from DCS, OpenStreetMap and by hand. Airfield types are the names
// of the aerodrome mapping standard (AMDB). Any other property is refused by name.

import { type Checked, fail, isObject, isText, unknownKey } from '../checks.ts';
import { isCycleDate, isSource } from '../publication.ts';

const POLYGON = 'Polygon';
const LINE = 'LineString';
const POINT = 'Point';
export const FEATURE_TYPES = {
  AIRSPACE: { TMA: POLYGON, CTR: POLYGON },
  AIRWAYS: { LOW: LINE, HIGH: LINE },
  AIRFIELD: {
    RunwayElement: POLYGON,
    TaxiwayElement: POLYGON,
    ApronElement: POLYGON,
    VerticalPolygonalStructure: POLYGON,
    TaxiwayGuidanceLine: LINE,
    TaxiwayHoldingPosition: LINE,
    ParkingStandLocation: POINT,
  },
} as const;
export type ChartKind = keyof typeof FEATURE_TYPES;

type Position = [number, number]; // [lon, lat]
export type ChartFeature = {
  type: 'Feature';
  properties: { type: string; name: string | null; limits?: string; source?: string };
  geometry: { type: string; coordinates: unknown };
};
export type Chart = {
  kind: ChartKind;
  source: string;
  cycle: string;
  geojson: { type: 'FeatureCollection'; features: ChartFeature[] };
};

const KEY_RE = /^[A-Za-z][A-Za-z ]{0,63}\/[A-Z][A-Z0-9-]{1,31}$/;
const MAX_TEXT = 60;
const RING_MIN = 4;

function isKind(value: unknown): value is ChartKind {
  return typeof value === 'string' && Object.hasOwn(FEATURE_TYPES, value);
}

function isPosition(value: unknown): value is Position {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [lon, lat] = value as unknown[];
  return typeof lon === 'number' && Math.abs(lon) <= 180 && typeof lat === 'number' && Math.abs(lat) <= 90;
}

function isLine(value: unknown, min = 2): value is Position[] {
  return Array.isArray(value) && value.length >= min && value.every(isPosition);
}

function isRing(value: unknown): boolean {
  if (!isLine(value, RING_MIN)) return false;
  const [first, last] = [value[0], value[value.length - 1]];
  return first?.[0] === last?.[0] && first?.[1] === last?.[1];
}

function hasForm(type: string, coordinates: unknown): boolean {
  if (type === POINT) return isPosition(coordinates);
  if (type === LINE) return isLine(coordinates);
  return Array.isArray(coordinates) && coordinates.length > 0 && coordinates.every(isRing);
}

const isShort = (value: unknown): boolean => isText(value) && value.length <= MAX_TEXT;

/** What is wrong with a feature, or undefined. */
function featureFault(feature: unknown, kind: ChartKind): string | undefined {
  if (!isObject(feature) || feature['type'] !== 'Feature') return 'must be a GeoJSON Feature';
  const { properties, geometry } = feature;
  if (!isObject(properties) || !isObject(geometry)) return 'needs properties and a geometry';
  const extra = Object.keys(properties).find((name) => !['type', 'name', 'limits', 'source'].includes(name));
  if (extra !== undefined) return `has an unknown property ${extra}`;
  const forms: Readonly<Record<string, string>> = FEATURE_TYPES[kind];
  const { type, name, limits, source } = properties;
  const form = typeof type === 'string' && Object.hasOwn(forms, type) ? forms[type] : undefined;
  if (form === undefined) return `type must be one of ${Object.keys(forms).join(', ')}`;
  if (name !== null && !isShort(name)) return `name must be null or 1 to ${String(MAX_TEXT)} characters`;
  if (limits !== undefined && !isShort(limits)) return `limits must be 1 to ${String(MAX_TEXT)} characters`;
  if (source !== undefined && !isSource(source)) return 'source is not a source name';
  if (geometry['type'] !== form || !hasForm(form, geometry['coordinates'])) {
    return `a ${String(type)} must be a ${form} of [lon, lat] points${form === POLYGON ? ', each ring closed' : ''}`;
  }
  return undefined;
}

export function validateChart(key: string, record: Record<string, unknown>): Checked<Chart> {
  if (!KEY_RE.test(key)) return fail('key must be <theater>/<name>, the name in capital letters: Syria/LTAG');
  const extra = unknownKey(record, ['kind', 'source', 'cycle', 'geojson']);
  if (extra !== undefined) return fail(extra);
  const { kind, source, cycle, geojson } = record;
  if (!isKind(kind)) return fail(`kind must be one of ${Object.keys(FEATURE_TYPES).join(', ')}`);
  if (!isSource(source)) return fail('source must be 2 to 20 capital letters, digits or hyphens, a letter first');
  if (!isCycleDate(cycle)) return fail('cycle must be a date, YYYY-MM-DD');
  if (!isObject(geojson) || geojson['type'] !== 'FeatureCollection' || !Array.isArray(geojson['features'])) {
    return fail('geojson must be a FeatureCollection');
  }
  const features = geojson['features'] as unknown[];
  if (features.length === 0) return fail('geojson has no feature: delete the chart instead');
  for (const [i, feature] of features.entries()) {
    const fault = featureFault(feature, kind);
    if (fault !== undefined) return fail(`feature ${String(i)}: ${fault}`);
  }
  return {
    ok: true,
    value: { kind, source, cycle, geojson: { type: 'FeatureCollection', features: features as ChartFeature[] } },
  };
}
