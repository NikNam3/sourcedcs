// An airfield record's checks, from refdata/schema/airfields.schema.json's airfield entry plus theater, and the
// icao/icaoKind rule of refdata/check/airfields.test.mjs (DES-SSOT-P05 §5.1). The key is <theater>/<dcsId> of the
// record. No other keys. The record is rebuilt from the checked fields.

export const ICAO_KINDS = ['ICAO', 'PSEUDO', 'NONE'] as const;
export type IcaoKind = (typeof ICAO_KINDS)[number];

export type Airfield = {
  theater: string;
  dcsId: number;
  dcsName: string;
  aliases: string[];
  icao: string | null;
  icaoKind: IcaoKind;
  source: string;
};

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

const AIRFIELD_KEYS = ['theater', 'dcsId', 'dcsName', 'aliases', 'icao', 'icaoKind', 'source'];
// An assigned ICAO code is four letters; a pseudo code (OS57 and the like) may hold digits.
const CODE_PATTERN: Record<Exclude<IcaoKind, 'NONE'>, RegExp> = { ICAO: /^[A-Z]{4}$/, PSEUDO: /^[A-Z0-9]{4}$/ };

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isIcaoKind(value: unknown): value is IcaoKind {
  return ICAO_KINDS.includes(value as IcaoKind);
}

function fail(detail: string): { ok: false; detail: string } {
  return { ok: false, detail };
}

function checkAliases(aliases: unknown, dcsName: string): Checked<string[]> {
  const bad = fail('aliases must be an array of distinct non-empty strings, none equal to dcsName');
  if (!Array.isArray(aliases) || !aliases.every(isText)) return bad;
  if (new Set(aliases).size !== aliases.length || aliases.includes(dcsName)) return bad;
  return { ok: true, value: [...aliases] };
}

function checkIcao(icao: unknown, icaoKind: IcaoKind): Checked<string | null> {
  if ((icao === null) !== (icaoKind === 'NONE')) return fail('icao must be null exactly when icaoKind is NONE');
  if (icaoKind === 'NONE') return { ok: true, value: null };
  if (typeof icao !== 'string' || !CODE_PATTERN[icaoKind].test(icao)) {
    return fail(icaoKind === 'ICAO' ? 'icao must be four letters A-Z' : 'icao must be four characters A-Z or 0-9');
  }
  return { ok: true, value: icao };
}

export function validateAirfield(key: string, record: Record<string, unknown>): Checked<Airfield> {
  const extra = Object.keys(record).find((name) => !AIRFIELD_KEYS.includes(name));
  if (extra !== undefined) return fail(`record has an unknown key ${extra}`);
  const { theater, dcsId, dcsName, icaoKind, source } = record;
  if (!isText(theater)) return fail('theater must be a non-empty string');
  if (typeof dcsId !== 'number' || !Number.isInteger(dcsId) || dcsId < 1) {
    return fail('dcsId must be an integer of at least 1');
  }
  if (!isText(dcsName)) return fail('dcsName must be a non-empty string');
  const aliases = checkAliases(record.aliases, dcsName);
  if (!aliases.ok) return aliases;
  if (!isIcaoKind(icaoKind)) return fail(`icaoKind must be one of ${ICAO_KINDS.join(', ')}`);
  const icao = checkIcao(record.icao, icaoKind);
  if (!icao.ok) return icao;
  if (!isText(source)) return fail('source must be a non-empty string');
  const expected = `${theater}/${String(dcsId)}`;
  if (key !== expected) return fail(`key must be <theater>/<dcsId> of the record, ${expected}`);
  return { ok: true, value: { theater, dcsId, dcsName, aliases: aliases.value, icao: icao.value, icaoKind, source } };
}
