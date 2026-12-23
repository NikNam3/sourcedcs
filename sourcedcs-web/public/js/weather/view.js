'use strict';
/* The weather page's HTML out of one airport's report and the area forecast (SOT weather.fields). Pure: text in, text out. */
(function (root) {
  var node = typeof module !== 'undefined' && module.exports;
  var Codes = node ? require('./codes.js') : root.WeatherCodes;
  var Draw = node ? require('./draw.js') : root.WeatherDraw;
  var Flight = node ? require('./flight.js') : root.WeatherFlight;

  function esc(value) { return String(value).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function dim(label, value, alert) { return '<span><span class="wx-dim">' + label + '</span> <strong' + (alert ? ' class="wx-alert"' : '') + '>' + esc(value) + '</strong></span>'; }
  function limit(category) { return category === 'VFR' ? '' : 'wx-' + category.toLowerCase(); }
  function badge(category) { return '<span class="wx-cat ' + limit(category) + '">' + category + '</span>'; }
  function dash(value) { return value === null || value === undefined || value === '' ? '-' : value; }
  function miles(h) { return h.visibilitySm > 6 ? '6+' : h.visibility; }
  function runwayWind(o) { return o.runway === null ? '' : 'RWY ' + o.runway + ' &nbsp;HW ' + o.headwindKt + ' &nbsp;XW ' + Math.abs(o.crosswindKt); }

  function atis(a) {
    var frequencies = [a.uhf, a.vhf].filter(Boolean).map(function (mhz) { return mhz.toFixed(3); }).join('<br>');
    return '<div class="wx-atis"><div><span class="wx-dim">ATIS</span><strong>' + (a.off ? '-' : esc(a.letter)) + '</strong><span>' + frequencies + '</span></div>' +
      '<p>' + (a.off ? '<strong>OFF AIR</strong><br>' + esc(a.off.replace(/_/g, ' ')) : esc(a.text).replace(/\n/g, ' ')) + '</p></div>';
  }

  function now(field) {
    var o = field.observation, next = field.nextChange;
    var seen = o === null ? '<p><strong>NO OBSERVATION</strong></p>' :
      '<div class="wx-line">' + badge(o.category) + dim('OBS', Codes.hhmm(o.atZuluMs) + 'Z') + dim('Next change', next ? Codes.hhmm(next.atZuluMs) + 'Z ' + next.text : 'NIL') + '</div>' +
      '<div class="wx-big"><div><span>Visibility</span><strong>' + esc(o.visibility) + ' SM</strong><span>' + dash(o.weather.join(' ')) + '</span></div>' +
      '<div><span>Ceiling</span><strong>' + (o.ceilingFt === null ? 'NIL' : Codes.thousands(o.ceilingFt)) + '</strong><span>' + esc(o.sky) + '</span></div>' +
      '<div><span>Altimeter</span><strong>' + o.altimeter + '</strong><span>' + o.temperatureC + ' °C</span></div></div>' +
      '<p class="wx-metar">' + esc(field.metar) + '</p>';
    return '<div class="wx-compass">' + Draw.compass(field.ends, o && o.wind) + (o ? '<strong>' + (o.wind.calm ? 'CALM' : Codes.wind(o.wind) + ' KT') + '</strong><span>' + runwayWind(o) + '</span>' : '') + '</div>' +
      '<div class="wx-obs">' + seen + '</div>' + atis(field.atis);
  }

  var LEG_HEAD = [['', 7], ['Time', 8], ['Category', 9.5], ['Wind', 10.5], ['RWY', 6.5], ['HW kt', 7.5], ['XW kt', 7.5], ['Vis SM', 8], ['WX', 7], ['Sky', 13.5], ['Altimeter', 9], ['Light', 6]];
  function table(cls, head, rows) {
    return '<table class="wx-table ' + cls + '"><thead><tr>' + head.map(function (h) { return '<th scope="col" style="width:' + h[1] + '%">' + (h[0] || '<span aria-hidden="true">&nbsp;</span>') + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><th scope="row">' + r[0] + '</th>' + r.slice(1).map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
  }
  function leg(name, h) {
    return [name, Codes.dayTime(h.atZuluMs), badge(h.category), Codes.wind(h.wind), dash(h.runway), dash(h.headwindKt), h.crosswindKt === null ? '-' : Math.abs(h.crosswindKt), miles(h),
      dash(h.weather.join(' ')), esc(h.sky).replace(/ /g, '<br>'), h.altimeter, h.light === 'NIGHT' ? 'Night' : 'Day'];
  }

  function hourOptions(hours, at, kind) {
    var known = hours.map(function (h, i) { return h ? i : -1; }).filter(function (i) { return i >= 0; });
    return known.filter(function (i) { return kind === 'dep' ? i < known[known.length - 1] : i > at.dep; }).map(function (i) {
      return '<option value="' + hours[i].atZuluMs + '"' + (i === at[kind] ? ' selected' : '') + '>' + Codes.dayTime(hours[i].atZuluMs) + '</option>';
    }).join('');
  }

  function ceilingCategory(ft) { return ft === null || ft > 3000 ? '' : ft < 500 ? 'wx-lifr' : ft < 1000 ? 'wx-ifr' : 'wx-mvfr'; }
  function visibilityCategory(sm) { return sm > 5 ? '' : sm < 1 ? 'wx-lifr' : sm < 3 ? 'wx-ifr' : 'wx-mvfr'; }

  /** The hours in columns under the side view. `realOf` turns an in-game time into the pilot's own `HH:MM`, `zone` names it. */
  function hourTable(hours, at, realOf, zone) {
    var cell = function (value, cls) { return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + value + '</td>'; };
    var row = function (name, of) { return '<tr><th scope="row">' + name + '</th>' + hours.map(function (h) { return h ? of(h) : cell(''); }).join('') + '</tr>'; };
    var first = hours.findIndex(Boolean), from = hours[first].atZuluMs - first * 3600000;
    return '<table class="wx-table wx-hours"><thead><tr><th scope="col">UTC</th>' + hours.map(function (h, i) {
      var name = Codes.hhmm(from + i * 3600000).slice(0, 2);
      return '<th scope="col"><button type="button" ' + (h ? 'data-hour="' + h.atZuluMs + '"' : 'disabled') + ' aria-label="Depart at ' + name + '00Z" aria-pressed="' + (i >= at.dep && i < at.arr) + '">' + name + '</button></th>';
    }).join('') + '</tr></thead><tbody>' +
      row(esc(zone), function (h) { return cell(realOf(h.atZuluMs)); }) +
      row('CIG ft', function (h) { return cell(h.ceilingFt === null ? '-' : Codes.thousands(h.ceilingFt), ceilingCategory(h.ceilingFt)); }) +
      row('VIS SM', function (h) {
        var c = h.chance;
        return c && c.visibilitySm < h.visibilitySm ? cell('[' + c.visibilitySm + ']', visibilityCategory(c.visibilitySm)) : cell(miles(h), visibilityCategory(h.visibilitySm));
      }) +
      row('WX', function (h) { return cell(dash(h.weather.join(' '))); }) +
      row('Wind dir', function (h) { return cell(h.wind.calm ? '-' : Codes.direction(h.wind.from) + '°'); }) +
      row('Wind kt', function (h) { return cell(h.wind.calm ? 'CALM' : h.wind.kt + (h.wind.gustKt ? 'G' + h.wind.gustKt : '')); }) +
      row('RWY', function (h) { return cell(dash(h.runway)); }) +
      row('XW kt', function (h) { return cell(h.crosswindKt === null ? '-' : Math.abs(h.crosswindKt)); }) + '</tbody></table>';
  }

  var LEGEND = '<div class="wx-legend"><span><b class="wx-mvfr">MVFR</b>CIG 1,000-3,000 ft / VIS 3-5 SM</span><span><b class="wx-ifr">IFR</b>CIG &lt;1,000 ft / VIS &lt;3 SM</span>' +
    '<span><b class="wx-lifr">LIFR</b>CIG &lt;500 ft / VIS &lt;1 SM</span><span>[ ] PROB30 / TEMPO</span></div>';

  function flight(field, at, realOf, zone) {
    if (!at) return '<div class="wx-pad"><h2>Departure and arrival</h2><p><strong>NO FORECAST</strong></p></div>';
    var hours = field.hours, plan = Flight.plan(hours, field.ends, at);
    return '<div class="wx-pick"><h2>Departure and arrival</h2>' +
      '<label><span class="wx-dim">ETD</span><select data-pick="dep">' + hourOptions(hours, at, 'dep') + '</select></label>' +
      '<label><span class="wx-dim">ETA</span><select data-pick="arr">' + hourOptions(hours, at, 'arr') + '</select></label><div>' + dim('ETE', plan.ete) + '</div></div>' +
      '<div class="wx-scroll">' + table('wx-legs', LEG_HEAD, [leg('DEP', hours[at.dep]), leg('ARR', hours[at.arr])]) + '</div>' +
      '<div class="wx-results">' + dim('ALTN', plan.alternate, plan.alternate === 'REQUIRED') + dim('APCH', plan.approach) + dim('ARR ' + plan.chance.kind, plan.chance.text, plan.chance.text !== 'NIL') + '</div>' +
      '<div class="wx-scroll wx-pad"><div class="wx-day">' + Draw.sideView(hours, field.sun, at) + hourTable(hours, at, realOf, zone) + '</div></div>' + LEGEND;
  }

  function outlook(area, taf) {
    var wind = function (w) { return w ? Codes.direction(w.from) + '/' + Codes.pad(w.kt) : '-'; };
    var height = function (key) { return function (a) { return a.clouds === null ? '-' : a.clouds === 'NIL' ? 'NIL' : Codes.thousands(a.clouds[key]) + ' ft'; }; };
    var row = function (name, of) { return [name].concat(area.map(of)); };
    return '<div><h2>Area forecast</h2><div class="wx-scroll">' + table('wx-area', [['Valid', 24]].concat(area.map(function (a) { return [Codes.hhmm(a.atZuluMs) + 'Z', 19]; })), [
      row('FL260', function (a) { return wind(a.fl260); }), row('6,500 ft', function (a) { return wind(a.ft6500); }), row('Cloud tops', height('topFt')), row('Cloud base', height('baseFt'))]) + '</div></div>' +
      '<div><h2>TAF</h2><p class="wx-taf">' + (taf === null ? '<strong>NO FORECAST</strong>' : esc(taf)) + '</p></div>';
  }

  var api = { now: now, flight: flight, outlook: outlook, table: table, dim: dim, esc: esc };
  if (node) module.exports = api;
  else root.WeatherView = api;
})(typeof window !== 'undefined' ? window : globalThis);
