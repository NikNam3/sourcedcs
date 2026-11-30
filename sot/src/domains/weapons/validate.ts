// The weapons records' checks, from refdata/schema/weapons-clsid-names.schema.json and weapons-short-codes.schema.json
// (DES-SSOT-P05 §5.1). No other keys. Each record is rebuilt from the checked fields. The two category lists are the
// values today's short-codes.json uses: its codes half is the renderer's set, its byDcsName half the encoder's.

export const CODE_CATS = ['agm', 'gbu', 'cbu', 'mk', 'rkt'] as const;
export const DCS_NAME_CATS = ['fox1', 'fox2', 'fox3', 'agm'] as const;

export type WeaponName = { name: string };
export type Code = { name: string; full: string; cat: (typeof CODE_CATS)[number] };
export type DcsName = { cat: (typeof DCS_NAME_CATS)[number]; code: string | null };

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

// A loadout code: digits with an optional letter before and after (3, 65D, B107).
const CODE_KEY = /^[A-Z]?[0-9]+[A-Z]?$/;

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function fail(detail: string): { ok: false; detail: string } {
  return { ok: false, detail };
}

function unknownKey(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  const extra = Object.keys(record).find((name) => !keys.includes(name));
  return extra === undefined ? undefined : `record has an unknown key ${extra}`;
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return list.includes(value as T);
}

// Item all: the key is a DCS CLSID.
export function validateName(_key: string, record: Record<string, unknown>): Checked<WeaponName> {
  const extra = unknownKey(record, ['name']);
  if (extra !== undefined) return fail(extra);
  if (!isText(record.name)) return fail('name must be a non-empty string');
  return { ok: true, value: { name: record.name } };
}

// Item codes: the key is the squadron's loadout code.
export function validateCode(key: string, record: Record<string, unknown>): Checked<Code> {
  if (!CODE_KEY.test(key)) return fail('key must be digits with an optional letter A-Z before and after');
  const extra = unknownKey(record, ['name', 'full', 'cat']);
  if (extra !== undefined) return fail(extra);
  const { name, full, cat } = record;
  if (!isText(name)) return fail('name must be a non-empty string');
  if (!isText(full)) return fail('full must be a non-empty string');
  if (!isOneOf(CODE_CATS, cat)) return fail(`cat must be one of ${CODE_CATS.join(', ')}`);
  return { ok: true, value: { name, full, cat } };
}

// Item dcs-names: the key is a DCS weapon name. A null code is a weapon counted, not coded (air-to-air).
export function validateDcsName(_key: string, record: Record<string, unknown>): Checked<DcsName> {
  const extra = unknownKey(record, ['cat', 'code']);
  if (extra !== undefined) return fail(extra);
  const { cat, code } = record;
  if (!isOneOf(DCS_NAME_CATS, cat)) return fail(`cat must be one of ${DCS_NAME_CATS.join(', ')}`);
  if (code !== null && !isText(code)) return fail('code must be null or a non-empty string');
  return { ok: true, value: { cat, code } };
}
