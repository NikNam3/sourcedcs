'use strict';
/* How both weather pages write times, winds and amounts. */
(function (root) {
  var MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  var FRACTIONS = { 0.25: '1/4', 0.5: '1/2', 0.75: '3/4' };
  function pad(n, width) { return String(n).padStart(width || 2, '0'); }

  /** `0600` in UTC. */
  function hhmm(ms) { var d = new Date(ms); return pad(d.getUTCHours()) + pad(d.getUTCMinutes()); }
  /** `22/0600Z`. */
  function dayTime(ms) { return pad(new Date(ms).getUTCDate()) + '/' + hhmm(ms) + 'Z'; }
  /** `22 DEC`. */
  function dayMonth(ms) { var d = new Date(ms); return pad(d.getUTCDate()) + ' ' + MONTHS[d.getUTCMonth()]; }
  function thousands(n) { return Number(n).toLocaleString('en-US'); }
  function direction(deg) { return pad(Math.round(deg / 10) * 10 % 360 || 360, 3); }

  /** Statute miles as said on the page: quarters, and nothing above six. */
  function miles(sm) {
    if (sm > 6) return '6+';
    var quarters = Math.floor(sm * 4 + 0.01) / 4, // whole metres of 3 SM are still 3 SM
         whole = Math.floor(quarters), part = FRACTIONS[quarters - whole];
    return part ? (whole ? whole + ' ' : '') + part : String(whole);
  }

  /** `270/14G24`. */
  function wind(w) { return w.calm ? 'CALM' : direction(w.from) + '/' + pad(w.kt) + (w.gustKt ? 'G' + w.gustKt : ''); }

  var api = { pad: pad, hhmm: hhmm, dayTime: dayTime, dayMonth: dayMonth, thousands: thousands, direction: direction, miles: miles, wind: wind };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeatherCodes = api;
})(typeof window !== 'undefined' ? window : globalThis);
