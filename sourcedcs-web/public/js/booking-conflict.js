/* One airspace booking as a line of text: its block, times and callsigns. For
   the booking in the way of a change (the SOT's `conflict`, or a booking as
   /api/bookings gives it). Pure; needs airspace-limits.js. */
(function (root) {
  'use strict';

  var Limits = typeof module !== 'undefined' && module.exports ? require('./airspace-limits.js') : root.AirspaceLimits;

  function minute(iso) { return iso.slice(0, 10) + ' ' + iso.slice(11, 16) + 'Z'; }

  /* '2026-12-16 14:00Z–15:00Z', the second date only when it is another day */
  function formatWindow(start, end) {
    var to = minute(end);
    return minute(start) + '–' + (end.slice(0, 10) === start.slice(0, 10) ? to.slice(11) : to);
  }

  /* `area` is the booked airspace's record, or null when it is not known. */
  function formatBooking(booking, area) {
    var parts = [
      Limits.formatBookedBlock(booking, area),
      formatWindow(booking.startUtc || booking.startTime, booking.endUtc || booking.endTime),
      booking.callsigns.join(', '),
    ];
    return parts.filter(Boolean).join(' · ');
  }

  var api = { formatWindow: formatWindow, formatBooking: formatBooking };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BookingConflict = api;
})(typeof window !== 'undefined' ? window : globalThis);
