// A theater record's checks, from refdata/schema/theaters.schema.json's theater entry (DES-SSOT-P05 §5.1, which
// also makes transitionAltFt required, and at least 1: crc-sync drops a value that is not above 0). No other keys,
// at any level. The record is rebuilt from the checked fields.

export type Tm = { lon0: number; fe: number; fn: number; k0: number };
export type MagneticVariation = { fixedDeg: number } | { offsetDeg: number };
export type TerrainExtent = { xMin: number; xMax: number; zMin: number; zMax: number };
export type Theater = {
  utcOffsetHours: number;
  transitionAltFt: number;
  tm?: Tm;
  magneticVariation?: MagneticVariation;
  terrainExtent?: TerrainExtent;
};

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

const MIN_OFFSET_HOURS = -12;
const MAX_OFFSET_HOURS = 14;
const THEATER_KEYS = ['utcOffsetHours', 'transitionAltFt', 'tm', 'magneticVariation', 'terrainExtent'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function unknownKey(object: Record<string, unknown>, allowed: readonly string[]): string | undefined {
  return Object.keys(object).find((key) => !allowed.includes(key));
}

function extraKey(field: string, object: Record<string, unknown>, allowed: readonly string[]) {
  const extra = unknownKey(object, allowed);
  return extra === undefined ? null : { ok: false as const, detail: `${field} has an unknown key ${extra}` };
}

function checkTm(tm: unknown): Checked<Tm> {
  const bad = { ok: false as const, detail: 'tm must be { lon0 (-180 to 180), fe, fn, k0 (above 0) }, numbers only' };
  if (!isObject(tm)) return bad;
  const extra = extraKey('tm', tm, ['lon0', 'fe', 'fn', 'k0']);
  if (extra !== null) return extra;
  const { lon0, fe, fn, k0 } = tm;
  if (!isNumber(lon0) || lon0 < -180 || lon0 > 180 || !isNumber(fe) || !isNumber(fn)) return bad;
  if (!isNumber(k0) || k0 <= 0) return bad;
  return { ok: true, value: { lon0, fe, fn, k0 } };
}

function checkVariation(mv: unknown): Checked<MagneticVariation> {
  const bad = { ok: false as const, detail: 'magneticVariation must be { fixedDeg } or { offsetDeg }, a number' };
  if (!isObject(mv) || Object.keys(mv).length !== 1) return bad;
  if (isNumber(mv.fixedDeg)) return { ok: true, value: { fixedDeg: mv.fixedDeg } };
  if (isNumber(mv.offsetDeg)) return { ok: true, value: { offsetDeg: mv.offsetDeg } };
  return bad;
}

function checkExtent(te: unknown): Checked<TerrainExtent> {
  const bad = { ok: false as const, detail: 'terrainExtent must be { xMin, xMax, zMin, zMax }, numbers, min < max' };
  if (!isObject(te)) return bad;
  const extra = extraKey('terrainExtent', te, ['xMin', 'xMax', 'zMin', 'zMax']);
  if (extra !== null) return extra;
  const { xMin, xMax, zMin, zMax } = te;
  if (!isNumber(xMin) || !isNumber(xMax) || !isNumber(zMin) || !isNumber(zMax)) return bad;
  if (xMin >= xMax || zMin >= zMax) return bad;
  return { ok: true, value: { xMin, xMax, zMin, zMax } };
}

export function validateTheater(_key: string, record: Record<string, unknown>): Checked<Theater> {
  const extra = extraKey('record', record, THEATER_KEYS);
  if (extra !== null) return extra;
  const { utcOffsetHours, transitionAltFt } = record;
  if (!isNumber(utcOffsetHours) || utcOffsetHours < MIN_OFFSET_HOURS || utcOffsetHours > MAX_OFFSET_HOURS) {
    return {
      ok: false,
      detail: `utcOffsetHours must be a number from ${String(MIN_OFFSET_HOURS)} to ${String(MAX_OFFSET_HOURS)}`,
    };
  }
  if (typeof transitionAltFt !== 'number' || !Number.isInteger(transitionAltFt) || transitionAltFt < 1) {
    return { ok: false, detail: 'transitionAltFt must be an integer of at least 1' };
  }
  const theater: Theater = { utcOffsetHours, transitionAltFt };
  if (record.tm !== undefined) {
    const tm = checkTm(record.tm);
    if (!tm.ok) return tm;
    theater.tm = tm.value;
  }
  if (record.magneticVariation !== undefined) {
    const mv = checkVariation(record.magneticVariation);
    if (!mv.ok) return mv;
    theater.magneticVariation = mv.value;
  }
  if (record.terrainExtent !== undefined) {
    const te = checkExtent(record.terrainExtent);
    if (!te.ok) return te;
    theater.terrainExtent = te.value;
  }
  return { ok: true, value: theater };
}
