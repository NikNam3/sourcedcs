/* The airspace form as HTML, from the form model's values: which fields a kind
   has, and which a running booking has fixed. Needs auth.js (esc), form-model.js,
   geometry-view.js, booking-conflict.js. */
(function (root) {
  'use strict';

  var Form = root.AirspaceForm;
  var LIMIT_HINT = root.AirspaceGeometryView.LIMIT_HINT;
  var POSITION_HINT = 'A Position id, e.g. CTR';
  var LIST_HINT = 'With commas between, e.g. LC, GC';

  /* [form field, label, {hint, ph, options}] in the order they are shown */
  var NAME = [['airspaceId', 'CODE', { hint: 'Letters, and digits after a dash: MOAE, W-12' }], ['name', 'NAME']];
  var TYPE = ['type', 'TYPE', { options: function (form) { return Form.TYPES[form.kind]; } }];
  var CONTROLLING = ['controllingPositionId', 'CONTROLLING POSITION', { hint: POSITION_HINT }];
  var USING = ['usingPositionId', 'USING POSITION', { hint: POSITION_HINT }];
  var LIMITS = [['floor', 'FLOOR', { hint: LIMIT_HINT, ph: 'SFC' }], ['ceiling', 'CEILING', { hint: LIMIT_HINT, ph: 'UNL' }]];
  var FREQUENCY = ['workingFrequencyMhz', 'FREQUENCY (MHZ)'];
  var FIELDS = {
    AREA: NAME.concat([TYPE, CONTROLLING, USING], LIMITS, [FREQUENCY, ['boundaryExempt', 'BOUNDARY EXEMPT', { check: true }], ['permanent', 'ACTIVE AT ALL TIMES', { check: true }]]),
    ROUTE: NAME.concat([TYPE, CONTROLLING, USING, FREQUENCY, ['defaultWidthNm', 'DEFAULT WIDTH (NM)']]),
    JURISDICTION: NAME.concat([CONTROLLING, ['ownerPositionIds', 'OWNERS', { hint: LIST_HINT }],
      ['airspaceClass', 'CLASS', { options: function () { return [''].concat(Form.CLASSES); } }],
      ['vfrService', 'VFR SERVICE', { options: function () { return [''].concat(Form.VFR_SERVICES); } }]],
    LIMITS, [['excludes', 'EXCLUDES', { hint: 'Codes of the areas cut out of this one, with commas between' }]]),
  };

  function attrs(name, off, hint) {
    return ' id="aa-' + name + '" data-f="' + name + '"' + (hint ? ' title="' + esc(hint) + '"' : '') + (off ? ' disabled' : '');
  }
  function options(values, selected) {
    return values.map(function (v) {
      return '<option value="' + esc(v) + '"' + (v === selected ? ' selected' : '') + '>' + esc(v.replace(/_/g, ' ') || '—') + '</option>';
    }).join('');
  }
  function control(field, form, off) {
    var name = field[0], how = field[2] || {};
    if (how.check) return '<input type="checkbox"' + attrs(name, off) + (form[name] ? ' checked' : '') + '>';
    if (how.options) return '<select class="form-select"' + attrs(name, off) + '>' + options(how.options(form), form[name]) + '</select>';
    return '<input class="form-input" type="text" value="' + esc(form[name]) + '"' + attrs(name, off, how.hint) +
      (how.ph ? ' placeholder="' + how.ph + '"' : '') + ' autocomplete="off">';
  }
  function group(name, label, inner) {
    return '<div class="form-group"><label class="form-label" for="aa-' + name + '">' + label + '</label>' + inner + '</div>';
  }

  /* `ed` is {form, key (null for a new one), record, lock} */
  function html(ed) {
    var form = ed.form, isNew = ed.key === null;
    var fixed = ed.lock ? ed.lock.fields : [];
    var off = function (name) { return fixed.indexOf(name) !== -1 || (!isNew && name === 'airspaceId'); };
    var kind = '<select class="form-select" data-redraw' + attrs('kind', !isNew) + '>' + options(Form.KINDS, form.kind) + '</select>';
    return '<div class="aa-panel-head"><span>' + esc(isNew ? 'NEW AIRSPACE, ' + form.theater.toUpperCase() : ed.key) + '</span>' +
      '<button class="bk-link-btn" data-act="close">CLOSE</button></div><div class="aa-panel-body">' +
      (ed.lock ? '<div class="aa-banner aa-banner--warn">BOOKED NOW: ' + esc(root.BookingConflict.formatBooking(ed.lock.booking, ed.record)) + '</div>' : '') +
      '<div class="aa-grid">' + group('kind', 'KIND', kind) +
      FIELDS[form.kind].map(function (f) { return group(f[0], f[1], control(f, form, off(f[0]))); }).join('') + '</div>' +
      root.AirspaceGeometryView.html(form, off('geometry')) +
      '<div class="aa-sub">SOURCE</div><textarea class="form-input aa-source" rows="3" aria-label="Source"' + attrs('sourceText') + '>' + esc(form.sourceText) + '</textarea>' +
      '<div id="aaResult" role="alert"></div>' +
      '<div class="aa-actions"><button class="btn btn-primary" data-act="save">' + (isNew ? 'CREATE' : 'SAVE') + '</button>' +
      (isNew ? '' : '<button class="btn btn-ghost" data-act="delete"' + (ed.lock ? ' disabled' : '') + '>DELETE</button>') + '</div></div>';
  }

  /* What is typed, back into the form: each input names its place with data-f. */
  function read(panel, form) {
    panel.querySelectorAll('[data-f]:not(:disabled)').forEach(function (el) {
      var path = el.dataset.f.split('.'), last = path.pop();
      var at = path.reduce(function (o, k) { return o[k]; }, form);
      at[last] = el.type === 'checkbox' ? el.checked : el.value;
    });
  }

  /* A refused change: the SOT's text and, when one is in the way, the booking.
     `stale` offers the newer record. */
  function refusalHtml(lines, booking, stale) {
    return '<div class="form-error"><ul class="aa-list">' +
      lines.concat(booking || []).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' +
      (stale ? '<button class="btn btn-ghost aa-small" data-act="reload">RELOAD</button>' : '') + '</div>';
  }

  root.AirspaceFormView = { html: html, read: read, refusalHtml: refusalHtml };
})(window);
