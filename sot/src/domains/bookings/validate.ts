// The airspace item's body checks (DES-SSOT-P04 §5.1). The rules are sourcedcs-web's routes/bookings.js POST and
// PUT ones: an airspaceRef of two non-empty strings of at most 64, a whole altitude of 0 to 100000 ft, valid times
// with the end after the start. Times are kept as ISO strings. The SOT sets id and createdAt in apply, so a body's
// values for them are ignored.

export const MIN_ALTITUDE_FT = 0;
export const MAX_ALTITUDE_FT = 100000;
const MAX_REF_LENGTH = 64;

export type AirspaceRef = { theater: string; airspaceId: string };
export type Slot = { startUtc: string; endUtc: string; altitudeFt: number };
export type NewBooking = Slot & { airspaceRef: AirspaceRef; bookedBy: { sub: string; name: string } };

export type BookingChange =
  { op: 'book'; booking: NewBooking } | ({ op: 'move'; id: number } & Slot) | { op: 'cancel'; id: number };

type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function refString(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value.length <= MAX_REF_LENGTH;
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function isAltitude(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_ALTITUDE_FT && value <= MAX_ALTITUDE_FT;
}

function time(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function checkSlot(b: Record<string, unknown>): Checked<Slot> {
  const start = time(b.startUtc);
  const end = time(b.endUtc);
  if (start === null || end === null || end <= start) {
    return { ok: false, detail: 'startUtc/endUtc must be valid, with endUtc after startUtc' };
  }
  if (!isAltitude(b.altitudeFt)) {
    return {
      ok: false,
      detail: `altitudeFt must be a whole number of feet between ${String(MIN_ALTITUDE_FT)} and ${String(MAX_ALTITUDE_FT)}`,
    };
  }
  return { ok: true, value: { startUtc: start.toISOString(), endUtc: end.toISOString(), altitudeFt: b.altitudeFt } };
}

function checkBooking(b: Record<string, unknown>): Checked<NewBooking> {
  const ref = b.airspaceRef;
  if (!isObject(ref) || !refString(ref.theater) || !refString(ref.airspaceId)) {
    return { ok: false, detail: 'airspaceRef { theater, airspaceId } is required' };
  }
  const slot = checkSlot(b);
  if (!slot.ok) return slot;
  const by = b.bookedBy;
  if (!isObject(by) || typeof by.sub !== 'string' || typeof by.name !== 'string') {
    return { ok: false, detail: 'booking.bookedBy must be { sub: string, name: string }' };
  }
  return {
    ok: true,
    value: {
      airspaceRef: { theater: ref.theater, airspaceId: ref.airspaceId },
      ...slot.value,
      bookedBy: { sub: by.sub, name: by.name },
    },
  };
}

export function validateBookingChange(body: unknown): Checked<BookingChange> {
  if (!isObject(body)) return { ok: false, detail: 'body must be an object' };
  if (body.op === 'book') {
    if (!isObject(body.booking)) return { ok: false, detail: 'booking must be an object' };
    const checked = checkBooking(body.booking);
    return checked.ok ? { ok: true, value: { op: 'book', booking: checked.value } } : checked;
  }
  if (body.op === 'move' || body.op === 'cancel') {
    const { id } = body;
    if (!isId(id)) return { ok: false, detail: 'id must be a positive integer' };
    if (body.op === 'cancel') return { ok: true, value: { op: 'cancel', id } };
    const slot = checkSlot(body);
    return slot.ok ? { ok: true, value: { op: 'move', id, ...slot.value } } : slot;
  }
  return { ok: false, detail: "op must be 'book', 'move' or 'cancel'" };
}
