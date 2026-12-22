'use strict';
/* What the weather page works out itself, because it hangs on the pilot's choice: the hours of departure and arrival, the time
   between, the alternate, the approach, the chance at arrival. Everything else comes ready from the SOT (weather.fields,
   crc-sync's reports). An hour without a forecast is null and is never offered. */
(function (root) {
  var ALTERNATE_CEILING_FT = 2000, ALTERNATE_VISIBILITY_SM = 3;
  var APPROACHES = { PA: 'PAR', TAC: 'TACAN', VR: 'VOR', BC: 'LOC BC' };

  /** The two hours by index: what was picked, or the next hour and two later; the arrival always after the departure. */
  function choose(hours, picked) {
    var known = [];
    hours.forEach(function (h, i) { if (h) known.push(i); });
    if (known.length < 2) return null;
    var last = known[known.length - 1];
    var indexOf = function (zuluMs) { return hours.findIndex(function (h) { return h && h.atZuluMs === zuluMs; }); };
    var dep = indexOf(picked.dep);
    if (dep === -1 || dep === last) dep = known[Math.min(1, known.length - 2)];
    var arr = indexOf(picked.arr);
    if (arr <= dep) arr = Math.min(dep + 2, last);
    return { dep: dep, arr: arr };
  }

  /** From an hour before the arrival to an hour after: REQUIRED below 2,000 ft or 3 SM, a PROB30 or TEMPO counted in. */
  function alternate(hours, arr) {
    var near = hours.slice(Math.max(0, arr - 1), arr + 2);
    var low = near.some(function (h) {
      if (!h) return false;
      var visibility = h.chance ? Math.min(h.visibilitySm, h.chance.visibilitySm) : h.visibilitySm;
      return visibility < ALTERNATE_VISIBILITY_SM || (h.ceilingFt !== null && h.ceilingFt < ALTERNATE_CEILING_FT);
    });
    if (low) return 'REQUIRED';
    return near.indexOf(null) === -1 ? 'NOT REQUIRED' : 'NO FORECAST';
  }

  function approach(hour, ends) {
    if (hour.runway === null) return 'NIL';
    if (hour.category === 'VFR') return 'VISUAL RWY ' + hour.runway;
    var end = ends.find(function (e) { return e.id === hour.runway; });
    var names = (end ? end.approaches : []).map(function (a) { return APPROACHES[a] || a; });
    return names.length ? names.join('/') + ' RWY ' + hour.runway : 'NIL';
  }

  /** `h+mm`, whole hours. */
  function plan(hours, ends, at) {
    var arrival = hours[at.arr], chance = arrival.chance;
    return {
      ete: at.arr - at.dep + '+00',
      alternate: alternate(hours, at.arr),
      approach: approach(arrival, ends),
      chance: { kind: chance ? chance.kind : 'PROB30', text: chance ? [chance.visibility + 'SM'].concat(chance.weather).join(' ') : 'NIL' },
    };
  }

  var api = { choose: choose, plan: plan, alternate: alternate, approach: approach };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeatherFlight = api;
})(typeof window !== 'undefined' ? window : globalThis);
