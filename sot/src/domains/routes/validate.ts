// A stereo route record's checks (docs/wip/DES-STEREO.md §4), moved from crc-sync's efsp/stereo-routes.js. The key is the
// name as a controller sees it, one form only (the old normaliser that made `PACK 1` and `pack-1` one name is gone). The
// record is what a DD1801 needs from it: the field 15 route and level, the field 13 and 16 aerodromes, whether it is
// offered, and the squadron's note, never shown or filed (decisions.md H138 U4). Any other key is refused by name.

import { type Checked, fail, isObject, unknownKey } from '../checks.ts';

export type StereoRoute = {
  route: string;
  departure: string;
  destination: string;
  altitude: { unit: 'F' | 'A'; value: string };
  active: boolean;
  description?: string;
};

const KEY_RE = /^[A-Z][A-Z0-9]{0,11}$/;
const ICAO_RE = /^[A-Z]{4}$/;
const LEVEL_RE = /^\d{1,4}$/;
/** A DD1801's own route limit (flight-plans/validate.ts). */
const MAX_ROUTE = 1000;
const MAX_DESCRIPTION = 2000;
const KEYS = ['route', 'departure', 'destination', 'altitude', 'active', 'description'];

function altitudeOf(value: unknown): StereoRoute['altitude'] | null {
  if (!isObject(value) || Object.keys(value).some((k) => k !== 'unit' && k !== 'value')) return null;
  const { unit, value: level } = value;
  if ((unit !== 'F' && unit !== 'A') || typeof level !== 'string' || !LEVEL_RE.test(level)) return null;
  return { unit, value: level };
}

export function validateStereoRoute(key: string, record: Record<string, unknown>): Checked<StereoRoute> {
  if (!KEY_RE.test(key)) return fail('key must be the name: upper-case letters and digits, a letter first, at most 12');
  const extra = unknownKey(record, KEYS);
  if (extra !== undefined) return fail(extra);
  const { route, departure, destination, active, description } = record;
  if (typeof route !== 'string' || route.trim() === '' || route !== route.toUpperCase() || route.length > MAX_ROUTE) {
    return fail(`route must be non-empty upper-case text of at most ${String(MAX_ROUTE)} characters`);
  }
  if (typeof departure !== 'string' || !ICAO_RE.test(departure))
    return fail('departure must be a four-letter ICAO code');
  if (typeof destination !== 'string' || !ICAO_RE.test(destination)) {
    return fail('destination must be a four-letter ICAO code');
  }
  const altitude = altitudeOf(record.altitude);
  if (altitude === null) return fail("altitude must be { unit: 'F' | 'A', value: up to four digits }");
  if (typeof active !== 'boolean') return fail('active must be a boolean');
  if (description !== undefined && (typeof description !== 'string' || description.length > MAX_DESCRIPTION)) {
    return fail(`description must be text of at most ${String(MAX_DESCRIPTION)} characters`);
  }
  const value: StereoRoute = { route, departure, destination, altitude, active };
  return { ok: true, value: description === undefined ? value : { ...value, description } };
}
