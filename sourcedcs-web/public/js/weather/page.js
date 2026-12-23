'use strict';
/* weather.html: reads /api/weather every minute, keeps the pilot's airport and hours, and runs the clocks. */
(function (root) {
  var View = root.WeatherView, Codes = root.WeatherCodes, Flight = root.WeatherFlight;
  // crc-sync sends new reports at least with every new hour; older than this, nobody sends.
  var OLD_AFTER_MS = 75 * 60000, READ_EVERY_MS = 60000;
  var $ = function (id) { return document.getElementById(id); };
  var data = null, problem = null, icao = null, picked = {};
  var zone = (new Intl.DateTimeFormat('en-GB', { timeZoneName: 'short' }).formatToParts(new Date()).find(function (p) { return p.type === 'timeZoneName'; }) || { value: 'Local' }).value;

  function own(ms) { var d = new Date(ms); return Codes.pad(d.getHours()) + ':' + Codes.pad(d.getMinutes()); }
  // To five minutes: DCS never takes exactly as long to load as was allowed for.
  function realOf(zuluMs) { return own(Math.round((zuluMs - data.offsetMs) / 300000) * 300000); }

  /** Replaces an element's inside only when it says something else, and gives the focus back. */
  function put(id, html) {
    var el = $(id);
    if (el.said === html) return;
    var active = el.contains(document.activeElement) ? document.activeElement.dataset : null;
    var scrolled = Array.from(el.querySelectorAll('.wx-scroll'), function (s) { return s.scrollLeft; });
    el.innerHTML = el.said = html;
    el.querySelectorAll('.wx-scroll').forEach(function (s, i) { s.scrollLeft = scrolled[i] || 0; });
    var again = active && el.querySelector(active.pick ? '[data-pick="' + active.pick + '"]' : '[data-hour="' + active.hour + '"]');
    if (again) again.focus({ preventScroll: true });
  }

  function clocks() {
    var field = data.fields[icao], zulu = Date.now() + data.offsetMs;
    put('wxClock', '<strong>' + Codes.hhmm(zulu) + 'Z</strong>' + (field.utcOffsetHours === null ? '' : '<span>' + Codes.hhmm(zulu + field.utcOffsetHours * 3600000) + 'L</span>') + '<span>' + own(Date.now()) + ' ' + View.esc(zone) + '</span>');
  }

  function notice() {
    if (!data) return problem ? 'NO WEATHER DATA' : '';
    var asOf = Date.parse(data.asOf);
    return problem || data.old || Date.now() - asOf > OLD_AFTER_MS ? 'OLD DATA, LAST UPDATE ' + Codes.dayMonth(asOf) + ' ' + Codes.hhmm(asOf) + 'Z' : '';
  }

  function render() {
    $('wxNotice').textContent = notice();
    $('wxBody').hidden = !data;
    if (!data) return;
    var names = Object.keys(data.fields).sort();
    if (names.indexOf(icao) === -1) icao = names[0];
    var field = data.fields[icao];
    put('wxName', icao + ' <span>' + View.esc(field.name) + '</span>');
    $('wxAirport').hidden = names.length < 2;
    put('wxAirport', names.map(function (n) { return '<option' + (n === icao ? ' selected' : '') + '>' + n + '</option>'; }).join(''));
    clocks();
    put('wxNow', View.now(field));
    put('wxFlight', View.flight(field, Flight.choose(field.hours, picked), realOf, zone));
    put('wxArea', View.outlook(data.area, field.taf));
  }

  async function read() {
    try {
      var res = await fetch('/api/weather');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var next = await res.json();
      if (!Object.keys(next.fields).length) throw new Error('no airports');
      data = next; problem = null;
    } catch (err) {
      problem = err.message;
    }
    render();
  }

  $('wxAirport').addEventListener('change', function () { icao = this.value; render(); });
  $('wxFlight').addEventListener('change', function (e) { if (e.target.dataset.pick) { picked[e.target.dataset.pick] = Number(e.target.value); render(); } });
  $('wxFlight').addEventListener('click', function (e) { var b = e.target.closest('[data-hour]'); if (b) { picked.dep = Number(b.dataset.hour); render(); } });
  setInterval(function () { if (data) clocks(); }, 5000);
  setInterval(read, READ_EVERY_MS);
  read();
})(window);
