// The body checks of bookings.airspace (DES-SSOT-P05-AIRSPACE §5.2): the form of each field. What needs the area, the
// other bookings or the clock is checked in the change transaction, on the whole booking (domain.ts). Times become ISO
// strings and callsigns upper case; a limit stays as it was typed, null meaning the area's own.

import { checkLimit, type Band, type Unit } from '../limits.ts';

export type AirspaceRef = { theater: string; airspaceId: string };
export type Slot = Band & { startUtc: string; endUtc: string; callsigns: string[] };
export type NewBooking = Slot & { airspaceRef: AirspaceRef; bookedBy: { sub: string; name: string } };

export type BookingChange =
  | { op: 'book'; booking: NewBooking }
  | { op: 'change'; id: number; fields: Partial<Slot> }
  | { op: 'cancel'; id: number };

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };
type Fields = Record<string, unknown>;

const MAX_REF_LENGTH = 64;
const MAX_CALLSIGNS = 32;
const CALLSIGN = /^[A-Z0-9 ]{2,16}$/;
const UNITS: readonly Unit[] = ['MSL', 'FL'];
const SLOT_FIELDS = ['startUtc', 'endUtc', 'floor', 'ceiling', 'callsigns'] as const;

function fail(detail: string): { ok: false; detail: string } {
  return { ok: false, detail };
}

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unknownField(of: Fields, known: readonly string[]): string | undefined {
  return Object.keys(of).find((name) => !known.includes(name));
}

function isRefText(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value.length <= MAX_REF_LENGTH;
}

function checkTime(value: unknown, what: string): Checked<string> {
  const date = typeof value === 'string' ? new Date(value) : null;
  if (date === null || Number.isNaN(date.getTime())) return fail(`${what} must be a time`);
  return { ok: true, value: date.toISOString() };
}

function checkCallsigns(value: unknown): Checked<string[]> {
  const bad = fail(`callsigns must be at most ${String(MAX_CALLSIGNS)} names of 2 to 16 letters, digits and spaces`);
  if (!Array.isArray(value) || !value.every((name) => typeof name === 'string')) return bad;
  const names = [...new Set(value.map((name) => name.trim().replace(/\s+/g, ' ').toUpperCase()))];
  return names.length <= MAX_CALLSIGNS && names.every((name) => CALLSIGN.test(name)) ? { ok: true, value: names } : bad;
}

const CHECKS = {
  startUtc: (value: unknown) => checkTime(value, 'startUtc'),
  endUtc: (value: unknown) => checkTime(value, 'endUtc'),
  floor: (value: unknown) => checkLimit(value, 'floor', UNITS),
  ceiling: (value: unknown) => checkLimit(value, 'ceiling', UNITS),
  callsigns: checkCallsigns,
};

/** The slot fields the body gives, checked; one it leaves out is left out. */
function checkGiven(of: Fields): Checked<Partial<Slot>> {
  const given: Fields = {};
  for (const name of SLOT_FIELDS) {
    if (of[name] === undefined) continue;
    const checked = CHECKS[name](of[name]);
    if (!checked.ok) return checked;
    given[name] = checked.value;
  }
  return { ok: true, value: given };
}

function checkBooking(b: Fields): Checked<NewBooking> {
  const extra = unknownField(b, ['airspaceRef', 'bookedBy', ...SLOT_FIELDS]);
  if (extra !== undefined) return fail(`booking has an unknown field ${extra}`);
  const { airspaceRef: ref, bookedBy: by } = b;
  if (!isObject(ref) || !isRefText(ref['theater']) || !isRefText(ref['airspaceId'])) {
    return fail('airspaceRef { theater, airspaceId } is required');
  }
  if (!isObject(by) || typeof by['sub'] !== 'string' || typeof by['name'] !== 'string') {
    return fail('bookedBy must be { sub, name }');
  }
  const given = checkGiven(b);
  if (!given.ok) return given;
  const { startUtc, endUtc, floor = null, ceiling = null, callsigns = [] } = given.value;
  if (startUtc === undefined || endUtc === undefined) return fail('startUtc and endUtc are required');
  return {
    ok: true,
    value: {
      airspaceRef: { theater: ref['theater'], airspaceId: ref['airspaceId'] },
      startUtc,
      endUtc,
      floor,
      ceiling,
      callsigns,
      bookedBy: { sub: by['sub'], name: by['name'] },
    },
  };
}

function checkChange(body: Fields, id: number): Checked<BookingChange> {
  const extra = unknownField(body, ['op', 'id', ...SLOT_FIELDS]);
  if (extra !== undefined) return fail(`a change has no field ${extra}`);
  const given = checkGiven(body);
  if (!given.ok) return given;
  if (Object.keys(given.value).length === 0) return fail(`a change needs one of ${SLOT_FIELDS.join(', ')}`);
  return { ok: true, value: { op: 'change', id, fields: given.value } };
}

export function validateBookingChange(body: unknown): Checked<BookingChange> {
  if (!isObject(body)) return fail('body must be an object');
  const { op, id } = body;
  if (op === 'book') {
    if (!isObject(body['booking'])) return fail('booking must be an object');
    const checked = checkBooking(body['booking']);
    return checked.ok ? { ok: true, value: { op, booking: checked.value } } : checked;
  }
  if (op !== 'change' && op !== 'cancel') return fail("op must be 'book', 'change' or 'cancel'");
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 1) return fail('id must be a positive integer');
  return op === 'cancel' ? { ok: true, value: { op, id } } : checkChange(body, id);
}
