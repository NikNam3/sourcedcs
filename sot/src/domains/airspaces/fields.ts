// What the checks of an airspace record share: each reads one field, answers its value (null when it is missing and may
// be), and throws a FieldError naming it otherwise. validate.ts turns the error into the 400's detail.

import { checkLimit, isBand, type Band, type Unit } from '../limits.ts';

export type Fields = Record<string, unknown>;

export class FieldError extends Error {}

const CODE = /^[A-Z]+(-[A-Z0-9]+)*$/;
const CODE_LENGTH = { min: 2, max: 16 };
const POSITION_ID = /^[A-Z][A-Z0-9_-]{0,31}$/;
const FREQUENCY_MHZ = { min: 30, max: 400 };
const LIMIT_UNITS: readonly Unit[] = ['MSL', 'AGL', 'FL'];

export function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function onlyFields(of: Fields, known: readonly string[], where = ''): void {
  const extra = Object.keys(of).find((name) => !known.includes(name));
  if (extra !== undefined) throw new FieldError(`${where}unknown field ${extra}`);
}

/** A code a controller types (`MOAE`, `W-12`): never a single letter, and letters and digits only with a dash between. */
export function isCode(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length >= CODE_LENGTH.min && value.length <= CODE_LENGTH.max && CODE.test(value)
  );
}

export function text(value: unknown, what: string, max: number): string {
  if (typeof value !== 'string' || value === '' || value.trim() !== value || value.length > max) {
    throw new FieldError(`${what} must be 1 to ${String(max)} characters, without spaces around it`);
  }
  return value;
}

export function isPositionId(value: unknown): value is string {
  return typeof value === 'string' && POSITION_ID.test(value);
}

/** The form only: crc-sync knows which Positions exist. */
export function positionId(value: unknown, what: string): string | null {
  if (value === undefined || value === null) return null;
  if (!isPositionId(value)) throw new FieldError(`${what} must be a Position id or null`);
  return value;
}

export function oneOf<T extends string>(value: unknown, what: string, allowed: readonly T[]): T {
  const found = allowed.find((known) => known === value);
  if (found === undefined) throw new FieldError(`${what} must be one of ${allowed.join(', ')}`);
  return found;
}

export function frequency(value: unknown, what: string): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !(value >= FREQUENCY_MHZ.min && value <= FREQUENCY_MHZ.max)) {
    throw new FieldError(
      `${what} must be a number from ${String(FREQUENCY_MHZ.min)} to ${String(FREQUENCY_MHZ.max)} or null`,
    );
  }
  return value;
}

export function band(of: Fields, where = ''): Band {
  const floor = checkLimit(of['floor'], `${where}floor`, LIMIT_UNITS);
  if (!floor.ok) throw new FieldError(floor.detail);
  const ceiling = checkLimit(of['ceiling'], `${where}ceiling`, LIMIT_UNITS);
  if (!ceiling.ok) throw new FieldError(ceiling.detail);
  if (!isBand(floor.value, ceiling.value)) throw new FieldError(`${where}ceiling must be above floor`);
  return { floor: floor.value, ceiling: ceiling.value };
}

export function width(value: unknown, what: string, max: number): number {
  if (typeof value !== 'number' || !(value > 0 && value <= max)) {
    throw new FieldError(`${what} must be a number above 0 and at most ${String(max)}`);
  }
  return value;
}

export function isLatLon(lat: unknown, lon: unknown): boolean {
  return typeof lat === 'number' && lat >= -90 && lat <= 90 && typeof lon === 'number' && lon >= -180 && lon <= 180;
}
