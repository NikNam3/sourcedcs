'use strict';

// The booking calendar chip (docs/adr/0098 §9, DA-6: information only). crc-sync follows the SOT's airspace bookings and
// sends `efsp-airspace-calendar { theater, state, asOf, byAirspace: { [airspaceId]: [{ startUtc, endUtc, by,
// altitudeFt }] }, bookingUrl? }` on connect and on change. `state` is OK, OLD (the SOT is unreachable: the last bookings
// it gave, as of `asOf`) or UNAVAILABLE (no bookings known). A booking never changes an airspace's state: it is
// real-world time, while the airspace window is mission time (ADR 0079), so this shows REAL UTC with its date and says
// nothing else.

const STATES = new Set(['OK', 'OLD', 'UNAVAILABLE']);
const EMPTY = () => ({ theater: null, state: 'OK', asOf: null, byAirspace: {}, bookingUrl: null });
let _calendar = EMPTY();

/** Take a calendar frame. Anything malformed leaves an empty calendar rather than throwing. */
export function applyAirspaceCalendar(msg) {
  const by = (msg && msg.byAirspace && typeof msg.byAirspace === 'object' && !Array.isArray(msg.byAirspace)) ? msg.byAirspace : {};
  const byAirspace = {};
  for (const [id, list] of Object.entries(by)) {
    if (!Array.isArray(list)) continue;
    const rows = list.filter(b => b && Number.isFinite(Date.parse(b.startUtc)) && Number.isFinite(Date.parse(b.endUtc)));
    if (rows.length) byAirspace[id] = rows;
  }
  _calendar = {
    theater: (msg && typeof msg.theater === 'string') ? msg.theater : null,
    state: (msg && STATES.has(msg.state)) ? msg.state : 'OK',
    asOf: (msg && msg.state === 'OLD' && Number.isFinite(Date.parse(msg.asOf))) ? msg.asOf : null,
    byAirspace,
    bookingUrl: (msg && typeof msg.bookingUrl === 'string' && msg.bookingUrl) ? msg.bookingUrl : null,
  };
  return _calendar;
}

export function bookingUrl() { return _calendar.bookingUrl; }
export function _resetAirspaceCalendarForTest() { _calendar = EMPTY(); }

/**
 * The next booking for an airspace in `theater`: the first one that has not ended, by start time. `nowMs` is REAL time (a
 * booking is a real-world slot), so the caller passes the wall clock, never the mission clock.
 */
export function nextBooking(airspaceId, theater, nowMs, calendar = _calendar) {
  if (calendar.theater && theater && calendar.theater !== theater) return null;
  const rows = (calendar.byAirspace[airspaceId] || [])
    .filter(b => Date.parse(b.endUtc) > nowMs)
    .sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc));
  return rows[0] || null;
}

const hhmm = (iso) => new Date(Date.parse(iso)).toISOString().slice(11, 16).replace(':', '') + 'Z';
const ymd = (iso) => new Date(Date.parse(iso)).toISOString().slice(0, 10);

/**
 * `2026-10-03 1400Z–1600Z · RNG1 · FL230`: the date is always shown (it is real time, and may be days ahead), the end carries
 * its own date only when it is another day. `altText` formats the booked altitude (the panel passes its FL/feet writer).
 */
export function formatBooking(booking, altText = (ft) => String(ft)) {
  const sameDay = ymd(booking.startUtc) === ymd(booking.endUtc);
  const when = `${ymd(booking.startUtc)} ${hhmm(booking.startUtc)}–${sameDay ? '' : ymd(booking.endUtc) + ' '}${hhmm(booking.endUtc)}`;
  const bits = [when];
  if (booking.by) bits.push(String(booking.by));
  if (booking.altitudeFt != null && Number.isFinite(Number(booking.altitudeFt))) bits.push(altText(Number(booking.altitudeFt)));
  return bits.join(' · ');
}

const hhColonMm = (iso) => new Date(Date.parse(iso)).toISOString().slice(11, 16) + 'Z';

/**
 * What the card's chip shows for an airspace, or null for no chip (no booking and no link). `{label, text, asOf}`:
 * `NEXT BOOKING` with the booking, or `NO BOOKING`; an OLD calendar adds `as of hh:mmZ`; an UNAVAILABLE one is
 * `BOOKINGS UNAVAILABLE` alone. It stays grey either way (information only).
 */
export function bookingChipParts(airspaceId, theater, nowMs, altText, calendar = _calendar) {
  if (calendar.state === 'UNAVAILABLE') return { label: 'BOOKINGS UNAVAILABLE', text: null, asOf: null };
  const booking = nextBooking(airspaceId, theater, nowMs, calendar);
  if (!booking && !calendar.bookingUrl) return null;
  return {
    label: booking ? 'NEXT BOOKING' : 'NO BOOKING',
    text: booking ? formatBooking(booking, altText) : null,
    asOf: calendar.state === 'OLD' && calendar.asOf ? `as of ${hhColonMm(calendar.asOf)}` : null,
  };
}
