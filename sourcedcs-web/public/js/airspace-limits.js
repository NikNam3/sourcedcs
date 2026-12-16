/* A vertical limit as text: '5000' (MSL), '500 AGL', 'FL280', and back. The SOT
   keeps it as {value, unit}, null for none (docs/adr/0182). Pure functions, for
   the airspace and booking pages and the Discord notice. */
(function (root) {
  'use strict';

  var FEET = /^(\d+|\d{1,3}(?:,\d{3})+)\s*(?:FT)?\s*(MSL|AGL)?$/;
  var LEVEL = /^FL\s*(\d+)$/;

  /* null for an empty text, undefined for one that cannot be read. */
  function parseLimit(text) {
    var s = String(text == null ? '' : text).trim().toUpperCase();
    if (!s) return null;
    var level = LEVEL.exec(s);
    if (level) return { value: Number(level[1]), unit: 'FL' };
    var feet = FEET.exec(s);
    return feet ? { value: Number(feet[1].replace(/,/g, '')), unit: feet[2] || 'MSL' } : undefined;
  }

  function formatLimit(limit, whenNull) {
    if (!limit) return whenNull || '';
    if (limit.unit === 'FL') return 'FL' + limit.value;
    return String(limit.value) + (limit.unit === 'AGL' ? ' AGL' : '');
  }

  function formatBlock(floor, ceiling) {
    return formatLimit(floor, 'SFC') + '–' + formatLimit(ceiling, 'UNL');
  }

  /* A booking's block; a limit it leaves open is the area's own. `area` may be null: not known. */
  function formatBookedBlock(booking, area) {
    if (!area && !booking.floor && !booking.ceiling) return 'Whole area';
    var own = area || {};
    return formatBlock(booking.floor || own.floor, booking.ceiling || own.ceiling);
  }

  var api = { parseLimit: parseLimit, formatLimit: formatLimit, formatBlock: formatBlock, formatBookedBlock: formatBookedBlock };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AirspaceLimits = api;
})(typeof window !== 'undefined' ? window : globalThis);
