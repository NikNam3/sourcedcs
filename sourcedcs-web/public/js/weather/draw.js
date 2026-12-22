'use strict';
/* The weather page's two drawings as SVG text: the compass with the runways and the wind, and the side view of the next 24
   hours. Every value in them comes from the report. */
(function (root) {
  var Codes = typeof module !== 'undefined' && module.exports ? require('./codes.js') : root.WeatherCodes;
  var HOUR_MS = 3600000, LEFT = 80, HOUR_W = 40, RIGHT = LEFT + 24 * HOUR_W, GROUND = 220;
  // Feet to the drawing: the low levels, where a pilot lands, get the most room.
  var SCALE = [[0, GROUND], [1000, 180], [5000, 130], [10000, 93], [30000, 0]];

  function yOf(ft) {
    for (var i = 1; i < SCALE.length; i++) {
      var a = SCALE[i - 1], b = SCALE[i];
      if (ft <= b[0]) return Math.round(a[1] + (b[1] - a[1]) * (ft - a[0]) / (b[0] - a[0]));
    }
    return 0;
  }

  /** A wind barb whose staff points up from 0,0: a pennant 50 kt, a line 10, half a line 5. */
  function barb(kt) {
    var left = Math.round(kt / 5) * 5, d = 'M0 0V-26', y = -26;
    for (; left >= 50; left -= 50, y += 8) d += 'M0 ' + y + 'L10 ' + (y + 3) + 'L0 ' + (y + 6);
    for (; left >= 10; left -= 10, y += 5) d += 'M0 ' + y + 'L10 ' + (y - 4);
    if (left >= 5) { if (y === -26) y = -21; d += 'M0 ' + y + 'L5 ' + (y - 2); }
    return d;
  }

  /** Each runway once: its end with the lower number, and the other. */
  function runways(ends) {
    var other = function (id) { return Codes.pad((parseInt(id, 10) + 17) % 36 + 1) + ({ L: 'R', R: 'L', C: 'C' }[id.slice(2)] || ''); };
    return ends.filter(function (e) { return parseInt(e.id, 10) <= 18; }).map(function (e) { return { id: e.id, other: other(e.id), heading: e.headingTrue }; });
  }

  function compass(ends, wind) {
    var ticks = '';
    for (var a = 0; a < 360; a += 10) ticks += '<path d="M100 ' + (a % 30 ? 34 : 38) + 'V30" transform="rotate(' + a + ' 100 92)"/>';
    var all = runways(ends);
    var strips = all.map(function (r) {
      var beside = all.filter(function (o) { return Math.abs(o.heading - r.heading) < 5; });
      var x = 100 + (beside.indexOf(r) - (beside.length - 1) / 2) * 27;
      var label = function (y, text, turned) { return '<text x="' + x + '" y="' + y + '"' + (turned ? ' transform="rotate(180 ' + x + ' 47)"' : '') + '>' + text + '</text>'; };
      return '<g transform="rotate(' + r.heading + ' 100 92)"><rect x="' + (x - 11) + '" y="39" width="22" height="106" fill="var(--text)"/>' +
        '<path d="M' + x + ' 58V126" stroke="var(--bg-card)" stroke-width="2" stroke-dasharray="8 6"/>' +
        '<g font-size="12" font-weight="600" fill="var(--bg-card)" text-anchor="middle">' + label(141, r.id) + label(51, r.other, true) + '</g></g>';
    }).join('');
    var arrow = !wind || wind.calm ? '' : '<g transform="rotate(' + wind.from + ' 100 92)"><path d="M100 33L95.5 22H104.5Z" fill="var(--text)"/>' +
      '<path transform="translate(100 24)" d="' + barb(wind.kt) + '" fill="none" stroke="var(--text)" stroke-width="2.2"/></g>';
    // The barb takes the place of the letter it stands on.
    var letters = [['N', 0, 100, 22], ['E', 90, 174, 96], ['S', 180, 100, 172], ['W', 270, 26, 96]].filter(function (l) {
      return !arrow || Math.abs((wind.from - l[1] + 540) % 360 - 180) > 12;
    }).map(function (l) { return '<text x="' + l[2] + '" y="' + l[3] + '">' + l[0] + '</text>'; }).join('');
    var name = all.map(function (r) { return 'Runway ' + r.id + '/' + r.other; }).join(', ') + (wind ? ', wind ' + Codes.wind(wind) : '');
    return '<svg viewBox="0 -8 200 200" role="img" aria-label="' + name + '"><g fill="none" stroke="var(--border-strong)"><circle cx="100" cy="92" r="62"/>' + ticks + '</g>' +
      '<g font-size="12" font-weight="600" fill="var(--text-2)" text-anchor="middle">' + letters + '</g>' +
      strips + arrow + '</svg>';
  }

  /** Neighbouring hours that show the same, joined: `{ from, until, value }` in hour numbers; null values left out. */
  function runs(hours, valueOf) {
    var out = [];
    hours.forEach(function (h, i) {
      var value = h ? valueOf(h) : null, text = JSON.stringify(value), last = out[out.length - 1];
      if (last && last.text === text) last.until = i + 1;
      else out.push({ from: i, until: i + 1, value: value, text: text });
    });
    return out.filter(function (r) { return r.value !== null; });
  }

  function rect(x, y, width, height, rest) { return '<rect x="' + x + '" y="' + y + '" width="' + width + '" height="' + height + '" ' + rest + '/>'; }
  function text(x, y, fill, words, rest) { return '<text x="' + x + '" y="' + y + '" fill="' + fill + '" ' + (rest || '') + '>' + words + '</text>'; }
  var xOf = function (hour) { return LEFT + hour * HOUR_W; };

  /** The stretches of night in hours from the first, out of the next sunrise and sunset. */
  function nights(sun, from) {
    if (sun.riseZuluMs === null || sun.setZuluMs === null) return [];
    var rise = Math.min(24, (sun.riseZuluMs - from) / HOUR_MS), set = Math.min(24, (sun.setZuluMs - from) / HOUR_MS);
    return (set < rise ? [[set, rise]] : [[0, rise], [set, 24]]).filter(function (n) { return n[1] > n[0]; });
  }

  function cloudParts(hours, inNight) {
    var shapes = '', labels = '';
    runs(hours, function (h) { return h.clouds.length ? h.clouds : null; }).forEach(function (run) {
      run.value.forEach(function (c) {
        var top = yOf(c.topFt), height = Math.max(4, yOf(c.baseFt) - top), solid = c.cover === 'BKN' || c.cover === 'OVC';
        shapes += rect(xOf(run.from), top, (run.until - run.from) * HOUR_W, height, 'fill="var(--wx-cloud)" opacity="' + (c.cover === 'OVC' ? 1 : solid ? 0.85 : 0.55) + '"');
        if (run.until - run.from < 2) return;
        // Wind barbs stand at hours 1, 4, 7 …: a short label goes between two of them, a long one along the top of its cloud.
        var inside = solid && height >= 14, tall = inside && height >= 26, between = run.from + (5 - run.from % 3) % 3;
        var named = c.cover + Codes.pad(Math.round(c.baseFt / 100), 3) + (tall ? ' TOP ' + Codes.thousands(c.topFt) : '');
        labels += text(xOf(tall || between + 2 > run.until ? run.from : between) + 8, tall ? top + 13 : inside ? top + height / 2 + 4 : top + height + 13, inside ? 'var(--wx-cloud-text)' : inNight(run.from) ? '#fff' : 'var(--wx-sky-text)', named);
      });
    });
    return { shapes: shapes, labels: labels };
  }

  function fallParts(hours, inNight) {
    var out = '';
    runs(hours, function (h) { return h.weather.filter(function (w) { return /RA|SN/.test(w); })[0] || null; }).forEach(function (run) {
      var first = hours[run.from], base = Math.min.apply(null, first.clouds.map(function (c) { return c.baseFt; }).concat(10000)), d = '';
      for (var x = xOf(run.from) + 8; x < xOf(run.until) - 2; x += 13) for (var y = yOf(base) + 6; y < GROUND - 8; y += 18) d += 'M' + (x + y % 4) + ' ' + y + 'l-4 11';
      out += '<path d="' + d + '" stroke="var(--wx-rain)" stroke-width="1.5"/>' +
        text(xOf(run.from) + 8, 214, inNight(run.from) ? '#fff' : 'var(--wx-sky-text)', run.value, 'paint-order="stroke" stroke="' + (inNight(run.from) ? 'var(--wx-night)' : 'var(--wx-sky)') + '" stroke-width="4"');
    });
    return out;
  }

  function fogParts(hours, inNight) {
    return runs(hours, function (h) { return h.fogTopFt === null ? null : { top: h.fogTopFt, code: h.weather.indexOf('FG') === -1 ? 'BR' : 'FG' }; }).map(function (run) {
      var y = Math.min(yOf(run.value.top), GROUND - 6);
      return rect(xOf(run.from), y, (run.until - run.from) * HOUR_W, GROUND - y, 'fill="var(--wx-fog)" opacity="' + (run.value.code === 'FG' ? 1 : 0.6) + '"') +
        text(xOf(run.from) + 6, y - 5, inNight(run.from) ? '#fff' : 'var(--wx-sky-text)', run.value.code);
    }).join('');
  }

  function windParts(hours, inNight) {
    var out = '';
    for (var i = 1; i < hours.length; i += 3) {
      var h = hours[i];
      if (!h) continue;
      [[26000, 44, h.fl260], [6500, yOf(6500) + 8, h.ft6500]].forEach(function (level) {
        if (!level[2]) return;
        var inCloud = h.clouds.some(function (c) { return c.baseFt <= level[0] && c.topFt >= level[0]; });
        out += '<path transform="translate(' + (xOf(i) + HOUR_W / 2) + ' ' + level[1] + ') rotate(' + level[2].from + ')" d="' + barb(level[2].kt) + '" fill="none" stroke-width="1.8" stroke="' +
          (inCloud ? 'var(--wx-cloud-text)' : inNight(i) ? '#fff' : 'var(--wx-sky-text)') + '"/>';
      });
    }
    return out;
  }

  /** The next 24 hours from the side; `at` the picked hours, by index. */
  function sideView(hours, sun, at) {
    var first = hours.findIndex(Boolean), from = hours[first].atZuluMs - first * HOUR_MS;
    var dark = nights(sun, from);
    var inNight = function (hour) { return dark.some(function (n) { return hour + 0.5 >= n[0] && hour + 0.5 < n[1]; }); };
    var clouds = cloudParts(hours, inNight);
    var sunText = function (ms, name) {
      if (ms === null || ms > from + 24 * HOUR_MS) return '';
      var hour = (ms - from) / HOUR_MS, x = xOf(hour), right = name === 'Sunrise' ? hour > 3 : hour > 21;
      return text(right ? x - 6 : x + 6, 16, (name === 'Sunrise') === right ? '#fff' : 'var(--wx-sky-text)', name + ' ' + Codes.hhmm(ms) + 'Z', 'font-size="11" text-anchor="' + (right ? 'end' : 'start') + '" paint-order="stroke" stroke-width="4" stroke="' + ((name === 'Sunrise') === right ? 'var(--wx-night)' : 'var(--wx-sky)') + '"');
    };
    var scale = [[30000, 10, '30,000 ft'], [10000, 97, '10,000'], [5000, 134, '5,000'], [1000, 184, '1,000'], [0, GROUND, 'Ground']];
    return '<svg viewBox="0 0 1040 222" role="img" aria-label="Clouds, fog and rain over the airport for the next 24 hours, by height">' +
      rect(LEFT, 0, RIGHT - LEFT, GROUND, 'fill="var(--wx-sky)"') +
      dark.map(function (n) { return rect(xOf(n[0]), 0, (n[1] - n[0]) * HOUR_W, GROUND, 'fill="var(--wx-night)"'); }).join('') +
      clouds.shapes +
      '<path d="' + scale.slice(1, 4).map(function (s) { return 'M' + LEFT + ' ' + yOf(s[0]) + 'H' + RIGHT; }).join('') + '" stroke="var(--text-2)" stroke-opacity=".35" stroke-dasharray="2 5"/>' +
      '<g font-size="12" font-weight="600">' + fallParts(hours, inNight) + fogParts(hours, inNight) + clouds.labels + sunText(sun.setZuluMs, 'Sunset') + sunText(sun.riseZuluMs, 'Sunrise') + '</g>' +
      '<g font-size="11" text-anchor="end">' + scale.map(function (s) { return text(74, s[1], 'var(--text-2)', s[2]); }).join('') + '</g>' +
      windParts(hours, inNight) +
      rect(xOf(at.dep), 1.5, (at.arr - at.dep) * HOUR_W, GROUND - 3, 'fill="var(--wx-sel)" fill-opacity=".16" stroke="var(--wx-sel)" stroke-width="3"') + '</svg>';
  }

  var api = { yOf: yOf, barb: barb, runways: runways, runs: runs, nights: nights, compass: compass, sideView: sideView };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeatherDraw = api;
})(typeof window !== 'undefined' ? window : globalThis);
