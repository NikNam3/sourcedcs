// A published point record's checks (docs/adr/0193). The key is the waypoint's name. The record is where it is, whether it
// is on an FIR boundary, which navaid stands there (null: it is a waypoint), the flight levels at which free route traffic may enter or leave there (null: it may not), the
// publication it is from and the AIRAC date it last changed. Any other key is refused by name.

import { type Checked, fail, unknownKey } from '../checks.ts';
import { isCycleDate, isSource } from '../publication.ts';

export const LEVEL_RULES = ['ODD', 'EVEN', 'ANY'] as const;
export type LevelRule = (typeof LEVEL_RULES)[number];

export const NAVAIDS = ['VOR', 'VOR/DME', 'VORTAC', 'TACAN', 'DME', 'NDB'] as const;
export type Navaid = (typeof NAVAIDS)[number];

export type PublishedPoint = {
  lat: number;
  lon: number;
  boundary: boolean;
  navaid: Navaid | null;
  entry: LevelRule | null;
  exit: LevelRule | null;
  source: string;
  cycle: string;
};

const KEY_RE = /^[A-Z][A-Z0-9]{1,4}$/;
const KEYS = ['lat', 'lon', 'boundary', 'navaid', 'entry', 'exit', 'source', 'cycle'];

function isWithin(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}

function isLevelRule(value: unknown): value is LevelRule | null {
  return value === null || LEVEL_RULES.some((rule) => rule === value);
}

function isNavaid(value: unknown): value is Navaid | null {
  return value === null || NAVAIDS.some((navaid) => navaid === value);
}

export function validatePublishedPoint(key: string, record: Record<string, unknown>): Checked<PublishedPoint> {
  if (!KEY_RE.test(key)) return fail('key must be the name: 2 to 5 capital letters or digits, a letter first');
  const extra = unknownKey(record, KEYS);
  if (extra !== undefined) return fail(extra);
  const { lat, lon, boundary, navaid = null, entry, exit, source, cycle } = record;
  if (!isWithin(lat, 90)) return fail('lat must be a number from -90 to 90');
  if (!isWithin(lon, 180)) return fail('lon must be a number from -180 to 180');
  if (typeof boundary !== 'boolean') return fail('boundary must be a boolean');
  if (!isNavaid(navaid)) return fail(`navaid must be null or one of ${NAVAIDS.join(', ')}`);
  if (!isLevelRule(entry)) return fail(`entry must be null or one of ${LEVEL_RULES.join(', ')}`);
  if (!isLevelRule(exit)) return fail(`exit must be null or one of ${LEVEL_RULES.join(', ')}`);
  if (!isSource(source)) return fail('source must be 2 to 20 capital letters, digits or hyphens, a letter first');
  if (!isCycleDate(cycle)) return fail('cycle must be a date, YYYY-MM-DD');
  return { ok: true, value: { lat, lon, boundary, navaid, entry, exit, source, cycle } };
}
