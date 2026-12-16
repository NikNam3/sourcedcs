/* The outline and the legs of the airspace form: typed tables, and beside them
   a plain drawing of what can be read so far. Values come from the form model;
   an input's data-f is its path in the form. Needs auth.js (esc), airspace-coords.js. */
(function (root) {
  'use strict';

  var CIRCLE_POINTS = 72;
  var POINT_HINT = 'Decimal degrees, or N36°12\'30" and E036°45\'00"';
  var PASTE_HINT = 'One point per line: 36.2083 36.75, N36°12\'30" E036°45\'00" or 36S XC 12345 12345';
  var LIMIT_HINT = '5000, 500 AGL or FL280';

  /* ── the drawing ── */

  function readable(pairs) {
    return pairs.map(function (p) {
      return [root.AirspaceCoords.parseCoord(p[0], 'lat'), root.AirspaceCoords.parseCoord(p[1], 'lon')];
    }).filter(function (p) { return p[0] !== null && p[1] !== null; });
  }

  /* The circle as points, without the part left of the line cut[0] to cut[1]. */
  function circlePoints(circle) {
    var centre = readable([[circle.lat, circle.lon]])[0];
    var radiusDeg = Number(circle.radiusNm) / 60;
    if (!centre || !(radiusDeg > 0)) return [];
    var cut = circle.cut ? readable(circle.cut) : [];
    var out = [];
    for (var i = 0; i < CIRCLE_POINTS; i++) {
      var bearing = (i / CIRCLE_POINTS) * 2 * Math.PI;
      var p = [centre[0] + radiusDeg * Math.cos(bearing), centre[1] + radiusDeg * Math.sin(bearing) / Math.cos(centre[0] * Math.PI / 180)];
      if (cut.length < 2 || !isLeft(p, cut[0], cut[1])) out.push(p);
    }
    return out;
  }
  function isLeft(p, from, to) {
    return (to[1] - from[1]) * (p[0] - from[0]) - (to[0] - from[0]) * (p[1] - from[1]) > 0;
  }

  function drawingHtml(form) {
    if (form.kind === 'ROUTE') return root.AirspaceCoords.outlineSvg(readable(form.legs.map(function (l) { return [l.lat, l.lon]; })), false);
    if (form.outline === 'CIRCLE') return root.AirspaceCoords.outlineSvg(circlePoints(form.circle), true);
    return form.outline === 'POLYGON' ? root.AirspaceCoords.outlineSvg(readable(form.points), true) : '';
  }

  /* ── the tables ── */

  function cell(path, value, label, off, hint) {
    return '<td><input class="form-input" data-f="' + path + '" value="' + esc(value) + '" aria-label="' + esc(label) + '"' +
      (hint ? ' title="' + esc(hint) + '"' : '') + (off ? ' disabled' : '') + ' autocomplete="off"></td>';
  }
  function removeCell(act, i, off) {
    return '<td>' + (off ? '' : '<button class="bk-link-btn bk-link-btn--danger" data-act="' + act + '" data-i="' + i + '" aria-label="Remove ' + (i + 1) + '">&times;</button>') + '</td>';
  }
  function small(act, label, hint) {
    return '<button class="btn btn-ghost aa-small" data-act="' + act + '"' + (hint ? ' title="' + esc(hint) + '"' : '') + '>' + label + '</button>';
  }
  function table(heads, rows) {
    return '<table class="aa-table aa-coords"><thead><tr>' + heads.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }
  function pointCells(path, pair, label, off) {
    return cell(path + '.0', pair[0], label + ' latitude', off, POINT_HINT) + cell(path + '.1', pair[1], label + ' longitude', off, POINT_HINT);
  }

  function polygonHtml(form, off) {
    var rows = form.points.map(function (p, i) {
      return '<tr><td>' + (i + 1) + '</td>' + pointCells('points.' + i, p, 'Point ' + (i + 1), off) + removeCell('rmpoint', i, off) + '</tr>';
    });
    return table(['#', 'LATITUDE', 'LONGITUDE', ''], rows) + (off ? '' :
      small('addpoint', '+ POINT') +
      '<textarea class="form-input aa-paste" id="aaPaste" rows="4" aria-label="Points to paste" title="' + esc(PASTE_HINT) + '"></textarea>' +
      small('paste', 'REPLACE FROM PASTE', PASTE_HINT));
  }

  function circleHtml(form, off) {
    var c = form.circle;
    var rows = ['<tr><td>CENTRE</td>' + cell('circle.lat', c.lat, 'Centre latitude', off, POINT_HINT) + cell('circle.lon', c.lon, 'Centre longitude', off, POINT_HINT) + '</tr>'];
    if (c.cut) {
      rows.push('<tr><td>CUT FROM</td>' + pointCells('circle.cut.0', c.cut[0], 'Cut from', off) + '</tr>');
      rows.push('<tr><td>CUT TO</td>' + pointCells('circle.cut.1', c.cut[1], 'Cut to', off) + '</tr>');
    }
    rows.push('<tr><td>RADIUS NM</td>' + cell('circle.radiusNm', c.radiusNm, 'Radius in nautical miles', off) + '<td></td></tr>');
    return table(['', 'LATITUDE', 'LONGITUDE'], rows) +
      (off ? '' : small(c.cut ? 'rmcut' : 'addcut', c.cut ? 'REMOVE CUT' : '+ CUT', 'A line; the part of the circle left of it, seen from FROM to TO, is removed'));
  }

  function legsHtml(form) {
    var last = form.legs.length - 1;
    var rows = form.legs.map(function (leg, i) {
      var path = 'legs.' + i + '.', name = 'Fix ' + (i + 1) + ' ';
      var exit = i === last;
      return '<tr><td>' + (i + 1) + '</td>' + cell(path + 'name', leg.name, name + 'name') +
        cell(path + 'lat', leg.lat, name + 'latitude', false, POINT_HINT) + cell(path + 'lon', leg.lon, name + 'longitude', false, POINT_HINT) +
        cell(path + 'floor', exit ? '' : leg.floor, name + 'floor', exit, LIMIT_HINT) + cell(path + 'ceiling', exit ? '' : leg.ceiling, name + 'ceiling', exit, LIMIT_HINT) +
        cell(path + 'widthNm', exit ? '' : leg.widthNm, name + 'width', exit, 'Empty: the default width') + removeCell('rmleg', i, false) + '</tr>';
    });
    return '<div class="aa-scroll">' + table(['#', 'FIX', 'LATITUDE', 'LONGITUDE', 'FLOOR', 'CEILING', 'WIDTH NM', ''], rows) + '</div>' + small('addleg', '+ FIX');
  }

  function shapesOf(kind) { return kind === 'AREA' ? ['NONE', 'POLYGON', 'CIRCLE'] : ['POLYGON', 'CIRCLE']; }

  /* The geometry part of the form; `off` disables it. */
  function html(form, off) {
    var body = form.kind === 'ROUTE' ? legsHtml(form) : '<select class="form-select aa-shape" data-f="outline" data-redraw aria-label="Outline"' + (off ? ' disabled' : '') + '>' +
      shapesOf(form.kind).map(function (s) { return '<option' + (s === form.outline ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' +
      (form.outline === 'POLYGON' ? polygonHtml(form, off) : form.outline === 'CIRCLE' ? circleHtml(form, off) : '');
    return '<div class="aa-sub">' + (form.kind === 'ROUTE' ? 'FIXES' : 'OUTLINE') + '</div><div class="aa-geo"><div>' + body +
      '</div><div id="aaDrawing">' + drawingHtml(form) + '</div></div>';
  }

  root.AirspaceGeometryView = { html: html, drawingHtml: drawingHtml, shapesOf: shapesOf, LIMIT_HINT: LIMIT_HINT };
})(window);
