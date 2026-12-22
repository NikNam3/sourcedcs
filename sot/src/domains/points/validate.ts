// A published point record's checks (docs/adr/0192). The key is the waypoint's name. The record is where it is, whether it
// is on an FIR boundary, the flight levels at which free route traffic may enter or leave there (null: it may not), the
// publication it is from and the AIRAC date it last changed. Any other key is refused by name.

import { type Checked, fail, unknownKey } from '../checks.ts';

export const LEVEL_RULES = ['ODD', 'EVEN', 'ANY'] as const;
export type LevelRule = (typeof LEVEL_RULES)[number];

export type PublishedPoint = {
  lat: number;
  lon: number;
  boundary: boolean;
  entry: LevelRule | null;
  exit: LevelRule | null;
  source: string;
  cycle: string;
};

const KEY_RE = /^[A-Z][A-Z0-9]{1,4}$/;
const SOURCE_RE = /^[A-Z][A-Z0-9-]{1,19}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KEYS = ['lat', 'lon', 'boundary', 'entry', 'exit', 'source', 'cycle'];

function isWithin(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}

function isLevelRule(value: unknown): value is LevelRule | null {
  return value === null || LEVEL_RULES.some((rule) => rule === value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value);
}

export function validatePublishedPoint(key: string, record: Record<string, unknown>): Checked<PublishedPoint> {
  if (!KEY_RE.test(key)) return fail('key must be the name: 2 to 5 capital letters or digits, a letter first');
  const extra = unknownKey(record, KEYS);
  if (extra !== undefined) return fail(extra);
  const { lat, lon, boundary, entry, exit, source, cycle } = record;
  if (!isWithin(lat, 90)) return fail('lat must be a number from -90 to 90');
  if (!isWithin(lon, 180)) return fail('lon must be a number from -180 to 180');
  if (typeof boundary !== 'boolean') return fail('boundary must be a boolean');
  if (!isLevelRule(entry)) return fail(`entry must be null or one of ${LEVEL_RULES.join(', ')}`);
  if (!isLevelRule(exit)) return fail(`exit must be null or one of ${LEVEL_RULES.join(', ')}`);
  if (typeof source !== 'string' || !SOURCE_RE.test(source)) {
    return fail('source must be 2 to 20 capital letters, digits or hyphens, a letter first');
  }
  if (!isDate(cycle)) return fail('cycle must be a date, YYYY-MM-DD');
  return { ok: true, value: { lat, lon, boundary, entry, exit, source, cycle } };
}
