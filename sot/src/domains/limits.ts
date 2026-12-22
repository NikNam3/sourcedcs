// A vertical limit as it is published: { value, unit }, or null for "none" (the surface for a floor, unlimited for a
// ceiling). It is stored as it was typed and never converted. Only comparing two limits needs one scale, feet: a
// flight level counts as hundreds of feet, an AGL floor as the surface and an AGL ceiling as unlimited, because the
// SOT has no terrain (DES-SSOT-P05-AIRSPACE §5.1). This is the only file that compares limits.

export type Unit = 'MSL' | 'AGL' | 'FL';
export type Limit = { value: number; unit: Unit };
export type Band = { floor: Limit | null; ceiling: Limit | null };

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

const MAX_VALUE: Readonly<Record<Unit, number>> = { MSL: 100_000, AGL: 100_000, FL: 1000 };
const FEET_PER_FLIGHT_LEVEL = 100;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The checked limit; a missing one is null. `units` are the ones this field allows. */
export function checkLimit(value: unknown, what: string, units: readonly Unit[]): Checked<Limit | null> {
  if (value === undefined || value === null) return { ok: true, value: null };
  const shape = `${what} must be { value, unit } or null, with unit ${units.join(', ')}`;
  if (!isObject(value) || Object.keys(value).some((key) => key !== 'value' && key !== 'unit')) {
    return { ok: false, detail: shape };
  }
  const unit = units.find((known) => known === value['unit']);
  if (unit === undefined) return { ok: false, detail: shape };
  const number = value['value'];
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 0 || number > MAX_VALUE[unit]) {
    return { ok: false, detail: `${what} must be a whole number from 0 to ${String(MAX_VALUE[unit])} in ${unit}` };
  }
  return { ok: true, value: { value: number, unit } };
}

function feet(limit: Limit): number {
  return limit.unit === 'FL' ? limit.value * FEET_PER_FLIGHT_LEVEL : limit.value;
}

export function floorFt(limit: Limit | null): number {
  return limit === null || limit.unit === 'AGL' ? -Infinity : feet(limit);
}

export function ceilingFt(limit: Limit | null): number {
  return limit === null || limit.unit === 'AGL' ? Infinity : feet(limit);
}

/** Is there anything between the two? Two heights above ground compare with each other. */
export function isBand(floor: Limit | null, ceiling: Limit | null): boolean {
  if (floor?.unit === 'AGL' && ceiling?.unit === 'AGL') return floor.value < ceiling.value;
  return floorFt(floor) < ceilingFt(ceiling);
}
