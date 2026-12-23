/* The airspace half of the booking page, without the page: which areas are
   offered, the board's cards, and the form's values to and from a booking. What
   a booking may be is the SOT's rule (docs/adr/0182); its refusal is shown.
   Pure functions; needs airspace-limits.js. */
(function (root) {
  'use strict';

  var inNode = typeof module !== 'undefined' && module.exports;
  var Limits = inNode ? require('./airspace-limits.js') : root.AirspaceLimits;

  /* The types a controller makes hot by a booking, as in the SOT (airspaces/area.ts). */
  var BOOKABLE_TYPES = ['MOA', 'RESTRICTED', 'WARNING', 'DANGER', 'ATCAA'];

  /* `airspaces` are the rows of GET /api/airspaces, {key, record, version}. */
  function bookable(airspaces) {
    return airspaces.filter(function (a) { return a.record.kind === 'AREA' && BOOKABLE_TYPES.indexOf(a.record.type) !== -1 && !a.record.permanent; });
  }

  function keyOf(ref) { return ref.theater + '/' + ref.airspaceId; }

  /* ── board ── */

  function cardOf(area) {
    return {
      id: keyOf(area), theater: area.theater, name: area.name, area: area,
      frequency: area.workingFrequencyMhz ? String(area.workingFrequencyMhz) : '', band: Limits.formatBlock(area.floor, area.ceiling),
    };
  }

  /* A card per bookable area, and one for a booked airspace that is not known (deleted, or no answer). */
  function cards(airspaces, bookings) {
    var byId = {};
    bookable(airspaces).forEach(function (a) { byId[a.key] = cardOf(a.record); });
    bookings.forEach(function (b) {
      if (b.resourceType !== 'airspace' || byId[keyOf(b.airspaceRef)]) return;
      var id = keyOf(b.airspaceRef);
      byId[id] = { id: id, theater: b.airspaceRef.theater, name: b.airspaceRef.airspaceId, frequency: '', band: '', area: null };
    });
    return Object.keys(byId).sort().map(function (id) { return byId[id]; });
  }

  /* ── form ── */

  /* A date (YYYY-MM-DD) and a 4-digit Zulu time (1900) as an ISO time, or null. */
  function composeIso(date, time) {
    var t = /^([01]\d|2[0-3])([0-5]\d)$/.exec(time.trim());
    return date && t ? date + 'T' + t[1] + ':' + t[2] + ':00.000Z' : null;
  }

  function callsignsOf(text) {
    return text.split(',').map(function (c) { return c.trim().toUpperCase(); }).filter(Boolean);
  }

  /* {body} for POST /api/bookings, or {error} naming the first value that cannot be read. */
  function fromForm(form) {
    if (!form.airspaceId) return { error: 'AIRSPACE: none' };
    var start = composeIso(form.startDate, form.startTime), end = composeIso(form.endDate, form.endTime);
    if (!start) return { error: 'START: ' + (form.startTime || 'no time') };
    if (!end) return { error: 'END: ' + (form.endTime || 'no time') };
    var floor = Limits.parseLimit(form.floor), ceiling = Limits.parseLimit(form.ceiling);
    if (floor === undefined) return { error: 'FLOOR: ' + form.floor };
    if (ceiling === undefined) return { error: 'CEILING: ' + form.ceiling };
    return { body: {
      resourceType: 'airspace', airspaceRef: { theater: form.theater, airspaceId: form.airspaceId },
      startTime: start, endTime: end, floor: floor, ceiling: ceiling, callsigns: callsignsOf(form.callsigns),
    } };
  }

  function hhmm(iso) { return iso.slice(11, 13) + iso.slice(14, 16); }

  function toForm(booking) {
    return {
      theater: booking.airspaceRef.theater, airspaceId: booking.airspaceRef.airspaceId,
      startDate: booking.startTime.slice(0, 10), startTime: hhmm(booking.startTime),
      endDate: booking.endTime.slice(0, 10), endTime: hhmm(booking.endTime),
      floor: Limits.formatLimit(booking.floor), ceiling: Limits.formatLimit(booking.ceiling), callsigns: booking.callsigns.join(', '),
    };
  }

  /* The fields of `body` that differ from the booking as the form showed it. A
     booking made in CRC starts between two minutes: left alone, it stays so. */
  function changesOf(booking, body) {
    var shown = fromForm(toForm(booking)).body;
    var changes = {};
    ['startTime', 'endTime', 'floor', 'ceiling', 'callsigns'].forEach(function (k) {
      if (JSON.stringify(shown[k]) !== JSON.stringify(body[k])) changes[k] = body[k];
    });
    return changes;
  }

  var api = { bookable: bookable, keyOf: keyOf, cards: cards, composeIso: composeIso, fromForm: fromForm, toForm: toForm, changesOf: changesOf };
  if (inNode) module.exports = api;
  else root.BookingAirspace = api;
})(typeof window !== 'undefined' ? window : globalThis);
