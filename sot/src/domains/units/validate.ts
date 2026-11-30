// A unit type record's checks (DES-SSOT-P05 §5.1). Every record names its kind, and each kind has its own check;
// only SAM is known so far (AIRPLANE, HELICOPTER, GROUND and SHIP join as fields are needed). The SAM check is
// refdata/schema/sam-systems.schema.json's system entry plus kind and priority (the old file order: the first
// system with a detect match wins). The key is <kind>/<shortName> of the record. No other keys. The record is
// rebuilt from the checked fields.

export type Sam = {
  kind: 'SAM';
  shortName: string;
  name: string;
  detect: string[];
  launchers: string[];
  radars: string[];
  rangeNm: number;
  maxAltFt: number;
  priority: number;
};

export type Unit = Sam;

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };
type KindCheck = (key: string, record: Record<string, unknown>) => Checked<Unit>;

const SAM_KEYS = ['kind', 'shortName', 'name', 'detect', 'launchers', 'radars', 'rangeNm', 'maxAltFt', 'priority'];

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function fail(detail: string): { ok: false; detail: string } {
  return { ok: false, detail };
}

function isInteger(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min;
}

// DCS unit type names: a non-empty array of distinct non-empty strings.
function checkTypes(field: string, value: unknown): Checked<string[]> {
  if (!Array.isArray(value) || value.length === 0 || !value.every(isText) || new Set(value).size !== value.length) {
    return fail(`${field} must be a non-empty array of distinct non-empty strings`);
  }
  return { ok: true, value: [...value] };
}

function validateSam(key: string, record: Record<string, unknown>): Checked<Sam> {
  const extra = Object.keys(record).find((name) => !SAM_KEYS.includes(name));
  if (extra !== undefined) return fail(`record has an unknown key ${extra}`);
  const { shortName, name, rangeNm, maxAltFt, priority } = record;
  if (!isText(shortName)) return fail('shortName must be a non-empty string');
  if (!isText(name)) return fail('name must be a non-empty string');
  const detect = checkTypes('detect', record.detect);
  if (!detect.ok) return detect;
  const launchers = checkTypes('launchers', record.launchers);
  if (!launchers.ok) return launchers;
  const radars = checkTypes('radars', record.radars);
  if (!radars.ok) return radars;
  if (typeof rangeNm !== 'number' || !Number.isFinite(rangeNm) || rangeNm <= 0) {
    return fail('rangeNm must be a number above 0');
  }
  if (!isInteger(maxAltFt, 1)) return fail('maxAltFt must be an integer of at least 1');
  if (!isInteger(priority, 0)) return fail('priority must be an integer of at least 0');
  const expected = `SAM/${shortName}`;
  if (key !== expected) return fail(`key must be <kind>/<shortName> of the record, ${expected}`);
  const value: Sam = {
    kind: 'SAM',
    shortName,
    name,
    detect: detect.value,
    launchers: launchers.value,
    radars: radars.value,
    rangeNm,
    maxAltFt,
    priority,
  };
  return { ok: true, value };
}

const KIND_CHECKS: Readonly<Record<string, KindCheck>> = { SAM: validateSam };

export const UNIT_KINDS: readonly string[] = Object.keys(KIND_CHECKS);

export function validateUnit(key: string, record: Record<string, unknown>): Checked<Unit> {
  const { kind } = record;
  if (!isText(kind)) return fail('kind must be a non-empty string');
  const check = Object.hasOwn(KIND_CHECKS, kind) ? KIND_CHECKS[kind] : undefined;
  if (check === undefined) return fail(`unknown unit kind ${kind}`);
  return check(key, record);
}
