/* The airspace form's values, all text as typed, and an airspace record, both
   ways. It only reads what is typed: what an airspace may be is the SOT's rule
   (docs/adr/0182), and its refusal is shown. Pure functions, no page. */
(function (root) {
  'use strict';

  var inNode = typeof module !== 'undefined' && module.exports;
  var Coords = inNode ? require('../airspace-coords.js') : root.AirspaceCoords;
  var Limits = inNode ? require('../airspace-limits.js') : root.AirspaceLimits;

  var KINDS = ['AREA', 'ROUTE', 'JURISDICTION'];
  var TYPES = {
    AREA: ['MOA', 'RESTRICTED', 'WARNING', 'PROHIBITED', 'DANGER', 'ALERT', 'CFA', 'NSA', 'ATCAA'],
    ROUTE: ['IR', 'VR', 'SR', 'LLTR'],
    JURISDICTION: [],
  };
  var CLASSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  var VFR_SERVICES = ['ALL_SEPARATED', 'IFR_SEPARATED', 'ADVISORY'];
  /* What a running booking fixes, as the SOT does. */
  var BOOKED_FIELDS = ['type', 'floor', 'ceiling', 'geometry'];

  function str(v) { return v == null ? '' : String(v); }
  function listText(v) { return (v || []).join(', '); }
  function pointText(p) { return p ? [str(p[0]), str(p[1])] : ['', '']; }

  /* ── record to form ── */

  function outlineToForm(geometry) {
    var g = geometry || {};
    var centre = g.centre || {};
    return {
      outline: g.source || 'NONE',
      points: (g.points || []).map(pointText),
      circle: {
        lat: str(centre.lat), lon: str(centre.lon), radiusNm: str(g.radiusNm),
        cut: g.cut ? [pointText(g.cut.from), pointText(g.cut.to)] : null,
      },
    };
  }

  function legToForm(leg) {
    return {
      name: leg.fix.name, lat: str(leg.fix.lat), lon: str(leg.fix.lon),
      floor: Limits.formatLimit(leg.floor), ceiling: Limits.formatLimit(leg.ceiling), widthNm: str(leg.widthNm),
    };
  }

  /* `record` may be no more than {theater, kind}, for a new airspace. */
  function toForm(record) {
    var form = outlineToForm(record.geometry);
    form.theater = record.theater;
    form.kind = record.kind;
    form.type = record.type || TYPES[record.kind][0] || '';
    ['airspaceId', 'name', 'controllingPositionId', 'usingPositionId', 'sourceText', 'airspaceClass', 'vfrService',
      'workingFrequencyMhz', 'defaultWidthNm'].forEach(function (k) { form[k] = str(record[k]); });
    form.floor = Limits.formatLimit(record.floor);
    form.ceiling = Limits.formatLimit(record.ceiling);
    form.ownerPositionIds = listText(record.ownerPositionIds);
    form.excludes = listText(record.excludes);
    form.boundaryExempt = Boolean(record.boundaryExempt);
    form.permanent = Boolean(record.permanent);
    form.legs = (record.legs || []).map(legToForm);
    return form;
  }

  /* ── form to record ── */

  /* Reads typed values; what it cannot read it names in `errors`. */
  function reader() {
    var errors = [];
    function bad(label, typed) { errors.push(label + ': ' + typed); return null; }

    function text(v) { return v.trim(); }
    function optional(v) { return v.trim() || null; }
    function list(v) { return v.split(/[\s,]+/).filter(Boolean); }
    function number(v, label) {
      if (!v.trim()) return null;
      var n = Number(v);
      return isFinite(n) ? n : bad(label, v);
    }
    function limit(v, label) {
      var l = Limits.parseLimit(v);
      return l === undefined ? bad(label, v) : l;
    }
    /* A plain number keeps all its decimals: an untouched outline must stay the same one. */
    function degrees(v, axis) {
      var n = Coords.parseCoord(v, axis);
      return n !== null && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : n;
    }
    function point(pair, label) {
      var lat = degrees(pair[0], 'lat'), lon = degrees(pair[1], 'lon');
      if (lat === null || lon === null) return bad(label, (pair[0] + ' ' + pair[1]).trim() || 'no point');
      return [lat, lon];
    }
    return { errors: errors, text: text, optional: optional, list: list, number: number, limit: limit, point: point };
  }

  function circleOf(circle, read) {
    var centre = read.point([circle.lat, circle.lon], 'CENTRE') || [null, null];
    return {
      source: 'CIRCLE',
      centre: { lat: centre[0], lon: centre[1] },
      radiusNm: read.number(circle.radiusNm, 'RADIUS'),
      cut: circle.cut ? { from: read.point(circle.cut[0], 'CUT FROM'), to: read.point(circle.cut[1], 'CUT TO') } : null,
    };
  }

  function outlineOf(form, read) {
    if (form.outline === 'CIRCLE') return circleOf(form.circle, read);
    if (form.outline !== 'POLYGON') return null;
    return { source: 'POLYGON', points: form.points.map(function (p, i) { return read.point(p, 'Point ' + (i + 1)); }) };
  }

  /* The last fix is the exit: it has no limits and no width. */
  function legOf(leg, i, isExit, read) {
    var where = 'Fix ' + (i + 1);
    var at = read.point([leg.lat, leg.lon], where) || [null, null];
    var fix = { name: read.text(leg.name), lat: at[0], lon: at[1] };
    if (isExit) return { fix: fix, floor: null, ceiling: null, widthNm: null };
    return {
      fix: fix,
      floor: read.limit(leg.floor, where + ' FLOOR'),
      ceiling: read.limit(leg.ceiling, where + ' CEILING'),
      widthNm: read.number(leg.widthNm, where + ' WIDTH'),
    };
  }

  var BY_KIND = {
    AREA: function (form, read) {
      return {
        type: form.type, usingPositionId: read.optional(form.usingPositionId),
        floor: read.limit(form.floor, 'FLOOR'), ceiling: read.limit(form.ceiling, 'CEILING'),
        boundaryExempt: form.boundaryExempt, permanent: form.permanent, workingFrequencyMhz: read.number(form.workingFrequencyMhz, 'FREQUENCY'),
        geometry: outlineOf(form, read),
      };
    },
    ROUTE: function (form, read) {
      return {
        type: form.type, usingPositionId: read.optional(form.usingPositionId),
        workingFrequencyMhz: read.number(form.workingFrequencyMhz, 'FREQUENCY'),
        defaultWidthNm: read.number(form.defaultWidthNm, 'DEFAULT WIDTH'),
        legs: form.legs.map(function (leg, i) { return legOf(leg, i, i === form.legs.length - 1, read); }),
      };
    },
    JURISDICTION: function (form, read) {
      return {
        ownerPositionIds: read.list(form.ownerPositionIds),
        airspaceClass: read.optional(form.airspaceClass), vfrService: read.optional(form.vfrService),
        floor: read.limit(form.floor, 'FLOOR'), ceiling: read.limit(form.ceiling, 'CEILING'),
        geometry: outlineOf(form, read), excludes: read.list(form.excludes),
      };
    },
  };

  /* {record}, or {errors: [text]} naming every value that cannot be read. */
  function toRecord(form) {
    var read = reader();
    var record = Object.assign({
      theater: form.theater, airspaceId: read.text(form.airspaceId), kind: form.kind, name: read.text(form.name),
      controllingPositionId: read.optional(form.controllingPositionId), sourceText: read.optional(form.sourceText),
    }, BY_KIND[form.kind](form, read));
    return read.errors.length ? { errors: read.errors } : { record: record };
  }

  /* ── what a running booking fixes ── */

  /* {fields, booking} while one of `bookings` (as /api/bookings gives them) runs in this airspace, else null. */
  function locked(record, bookings, now) {
    var running = bookings.filter(function (b) {
      var ref = b.resourceType === 'airspace' ? b.airspaceRef : null;
      return ref && ref.theater === record.theater && ref.airspaceId === record.airspaceId &&
        Date.parse(b.startTime) <= now && now < Date.parse(b.endTime);
    })[0];
    return running ? { fields: BOOKED_FIELDS, booking: running } : null;
  }

  var api = {
    KINDS: KINDS, TYPES: TYPES, CLASSES: CLASSES, VFR_SERVICES: VFR_SERVICES,
    toForm: toForm, toRecord: toRecord, locked: locked,
  };
  if (inNode) module.exports = api;
  else root.AirspaceForm = api;
})(typeof window !== 'undefined' ? window : globalThis);
