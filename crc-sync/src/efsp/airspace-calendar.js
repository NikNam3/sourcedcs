'use strict';

// The airspace booking calendar, information only (docs/adr/0098 §9, DA-6). A booking is real-world time and never
// changes an airspace's state, so this builds one message, `efsp-airspace-calendar`, for the loaded theater from the
// SOT's bookings.airspace answer (docs/wip/DES-SSOT-P04.md §5.3): the next NEXT_PER_AIRSPACE bookings of each airspace,
// and how good the answer is (`state` OK, OLD with its `asOf`, or UNAVAILABLE). `notify()` runs on every answer, on
// every theater change (app/sim-wiring.js) and on a ticker (so ended bookings drop); `onChange` fires only when the
// message would differ from the one last sent. The booker's sub never reaches a frame: `by` is the name.

const { WALL_CLOCK } = require('../mission-clock');
const log = require('../log').logger('efsp:airspace-calendar');

const NEXT_PER_AIRSPACE = 3; // engineering constant (briefing)

// One SOT record as a calendar row, or null when it is not a usable booking.
function rowOf(r) {
  const ref = r && r.airspaceRef;
  if (!ref || typeof ref.theater !== 'string' || typeof ref.airspaceId !== 'string') return null;
  if (!Number.isFinite(Date.parse(r.startUtc)) || !Number.isFinite(Date.parse(r.endUtc))) return null;
  const name = r.bookedBy && typeof r.bookedBy.name === 'string' ? r.bookedBy.name : '';
  return {
    theater: ref.theater,
    airspaceId: ref.airspaceId,
    startUtc: new Date(r.startUtc).toISOString(),
    endUtc: new Date(r.endUtc).toISOString(),
    by: name,
    altitudeFt: Number.isFinite(r.altitudeFt) ? r.altitudeFt : null,
  };
}

class AirspaceCalendar {
  /**
   * @param {object} deps
   * @param {() => (object|null)} deps.bookings the last bookings.airspace answer (a sot-client Known), or null
   * @param {() => (string|null)} deps.currentTheater the loaded mission's theater
   * @param {string|null} [deps.bookingUrl] the booking page link (CRCSYNC_SOURCEDCS_WEB_PUBLIC_URL); omitted from the message when unset
   * @param {(msg:object) => void} [deps.onChange]
   * @param {{now:()=>number}} [deps.wallClock] real time: a booking that has ended is not shown
   */
  constructor({ bookings, currentTheater, bookingUrl = null, onChange = () => {}, wallClock = WALL_CLOCK }) {
    this._bookings = bookings;
    this._theater = currentTheater;
    this._bookingUrl = bookingUrl || null;
    this._onChange = onChange;
    this._wall = wallClock;
    this._lastSent = null;
  }

  /** The message for the loaded theater now (`byAirspace` empty with no mission, no bookings or no answer). */
  message() {
    const theater = this._theater();
    const known = this._bookings();
    const usable = known && known.state === 'OK' && Array.isArray(known.value);
    const state = !usable ? 'UNAVAILABLE' : known.old ? 'OLD' : 'OK';
    const now = this._wall.now();
    const byAirspace = {};
    for (const b of usable ? known.value.map(rowOf) : []) {
      if (!b || b.theater !== theater || Date.parse(b.endUtc) <= now) continue;
      (byAirspace[b.airspaceId] = byAirspace[b.airspaceId] || []).push(b);
    }
    for (const id of Object.keys(byAirspace)) {
      byAirspace[id] = byAirspace[id]
        .sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc))
        .slice(0, NEXT_PER_AIRSPACE)
        .map(({ startUtc, endUtc, by, altitudeFt }) => ({ startUtc, endUtc, by, altitudeFt }));
    }
    const asOf = state === 'OLD' && typeof known.asOf === 'string' ? known.asOf : null;
    const msg = { version: 1, type: 'efsp-airspace-calendar', theater: theater || null, state, asOf, byAirspace };
    if (this._bookingUrl) msg.bookingUrl = this._bookingUrl;
    return msg;
  }

  /** Send when the message differs from the last one sent (a new answer, a theater change or an expiry). @returns {boolean} whether it was sent */
  notify() {
    const msg = this.message();
    const sig = JSON.stringify(msg);
    if (sig === this._lastSent) return false;
    this._lastSent = sig;
    try { this._onChange(msg); } catch (err) { log.error('calendar onChange failed', { err }); }
    return true;
  }
}

module.exports = { AirspaceCalendar, NEXT_PER_AIRSPACE };
