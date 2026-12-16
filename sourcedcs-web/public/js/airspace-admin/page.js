/* The airspace page: the list of a theater's airspaces and one open form. The
   records are the SOT's, read and changed through /api/airspaces. getToken,
   getUser, isBookingAdminRole, authHeaders, esc, logout come from /js/auth.js. */
(function (root) {
  'use strict';

  var Form = root.AirspaceForm, View = root.AirspaceFormView, Limits = root.AirspaceLimits;
  var STALE = 'Changed meanwhile';

  var token = getToken();
  var theater = '';
  var airspaces = [];   /* [{key, record, version}] */
  var ed = null;        /* the open form: {key, version, record, form, lock} */

  function $(id) { return document.getElementById(id); }
  function banner(msg, kind) {
    $('aaBanner').innerHTML = msg ? '<div class="aa-banner aa-banner--' + (kind || 'err') + '">' + esc(msg) + '</div>' : '';
  }

  /* Answers {status, ok, body, asOf}; status 0 when the website itself cannot be reached. */
  async function api(method, url, body) {
    try {
      var res = await fetch(url, {
        method: method, headers: authHeaders(token, body ? { 'Content-Type': 'application/json' } : {}),
        body: body ? JSON.stringify(body) : undefined,
      });
      var answer = await res.json().catch(function () { return { error: 'HTTP ' + res.status }; });
      return { status: res.status, ok: res.ok, body: answer, asOf: res.headers.get('X-SOT-As-Of') };
    } catch (_err) {
      return { status: 0, ok: false, body: { error: 'website unreachable' }, asOf: null };
    }
  }

  /* ── list ── */

  async function load() {
    var res = await api('GET', '/api/airspaces');
    if (!res.ok) { banner(res.body.error); return false; }
    banner(res.asOf ? 'OLD, as of ' + res.asOf.slice(0, 16).replace('T', ' ') + 'Z' : '', 'warn');
    airspaces = res.body.airspaces;
    if (!theater) theater = (airspaces[0] ? airspaces[0].record.theater : res.body.theaters[0]) || '';
    renderTheaters(res.body.theaters);
    renderTable();
    return true;
  }

  function renderTheaters(names) {
    $('aaTheater').innerHTML = names.map(function (t) {
      return '<option' + (t === theater ? ' selected' : '') + '>' + esc(t) + '</option>';
    }).join('');
    $('aaCreate').disabled = !theater;
  }

  function positionsText(r) {
    if (r.kind === 'JURISDICTION') return r.ownerPositionIds.join(', ');
    return [r.controllingPositionId, r.usingPositionId].filter(Boolean).join(' / ');
  }

  function renderTable() {
    var rows = airspaces.filter(function (a) { return a.record.theater === theater; }).map(function (a) {
      var r = a.record;
      var cells = [r.kind, r.kind === 'JURISDICTION' ? (r.airspaceClass ? 'CLASS ' + r.airspaceClass : '—') : r.type, r.airspaceId, r.name,
        positionsText(r) || '—', r.kind === 'ROUTE' ? '—' : Limits.formatBlock(r.floor, r.ceiling), r.workingFrequencyMhz || '—'];
      return '<tr class="aa-row" tabindex="0" data-key="' + esc(a.key) + '">' + cells.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
    }).join('');
    $('aaTable').innerHTML = '<thead><tr>' + ['KIND', 'TYPE', 'CODE', 'NAME', 'POSITIONS', 'LIMITS', 'MHZ'].map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + (rows || '<tr><td colspan="7">None</td></tr>') + '</tbody>';
  }

  /* ── form ── */

  function render() {
    $('aaEditor').innerHTML = View.html(ed);
    $('aaEditor').style.display = '';
  }
  function close() {
    ed = null;
    $('aaEditor').style.display = 'none';
    $('aaEditor').innerHTML = '';
  }

  function openNew() {
    var record = { theater: theater, kind: 'AREA' };
    ed = { key: null, version: null, record: record, form: Form.toForm(record), lock: null };
    render();
    $('aaEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* Opens an airspace as it is now, not as the list was read. */
  async function open(key) {
    var answers = await Promise.all([load(), api('GET', '/api/bookings')]);
    if (!answers[0]) return;
    var row = airspaces.filter(function (a) { return a.key === key; })[0];
    if (!row) { close(); banner('Airspace not found'); return; }
    var bookings = answers[1].ok ? answers[1].body.bookings : [];
    ed = { key: key, version: row.version, record: row.record, form: Form.toForm(row.record), lock: Form.locked(row.record, bookings, Date.now()) };
    render();
    $('aaEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function refused(res) {
    var conflict = res.body.conflict;
    $('aaResult').innerHTML = View.refusalHtml([res.body.error], conflict && root.BookingConflict.formatBooking(conflict, ed.record), res.body.error === STALE);
  }

  /* Sends one change of the open form; what was typed stays until it is accepted. */
  async function send(method, body) {
    var mine = ed;
    var buttons = $('aaEditor').querySelectorAll('.aa-actions button');
    buttons.forEach(function (b) { b.disabled = true; });
    var res = await api(method, '/api/airspaces' + (mine.key === null ? '' : '/' + mine.key.split('/').map(encodeURIComponent).join('/')), body);
    if (ed === mine) {
      if (res.ok) close();
      else {
        refused(res);
        buttons.forEach(function (b) { b.disabled = Boolean(mine.lock) && b.dataset.act === 'delete'; });
      }
    }
    if (res.ok) await load();
  }

  function save() {
    var read = Form.toRecord(ed.form);
    if (read.errors) { $('aaResult').innerHTML = View.refusalHtml(read.errors); return; }
    if (ed.key === null) send('POST', { record: read.record });
    else send('PUT', { record: read.record, version: ed.version });
  }

  /* Each button of the form; true when the form must be drawn again. */
  var ACTIONS = {
    addpoint: function (form) { form.points.push(['', '']); return true; },
    rmpoint: function (form, i) { form.points.splice(i, 1); return true; },
    addleg: function (form) { form.legs.push({ name: '', lat: '', lon: '', floor: '', ceiling: '', widthNm: '' }); return true; },
    rmleg: function (form, i) { form.legs.splice(i, 1); return true; },
    addcut: function (form) { form.circle.cut = [['', ''], ['', '']]; return true; },
    rmcut: function (form) { form.circle.cut = null; return true; },
    paste: function (form) {
      var read = root.AirspaceCoords.parsePoints($('aaPaste').value);
      if (read.badLines.length) { $('aaResult').innerHTML = View.refusalHtml(['Line ' + read.badLines.join(', ')]); return false; }
      form.points = read.points.map(function (p) { return [String(p[0]), String(p[1])]; });
      return true;
    },
    save: function () { save(); },
    delete: function () { if (confirm('Delete ' + ed.key + '?')) send('DELETE', { version: ed.version }); },
    reload: function () { open(ed.key); },
    close: function () { close(); },
  };

  function onClick(e) {
    var button = e.target.closest('[data-act]');
    if (!button || !ed) return;
    View.read($('aaEditor'), ed.form);
    if (ACTIONS[button.dataset.act](ed.form, Number(button.dataset.i))) render();
  }

  function onChange(e) {
    if (!ed || !e.target.dataset.f) return;
    View.read($('aaEditor'), ed.form);
    if (e.target.dataset.f === 'kind') {
      ed.form.type = Form.TYPES[ed.form.kind][0] || '';
      var shapes = root.AirspaceGeometryView.shapesOf(ed.form.kind);
      if (shapes.indexOf(ed.form.outline) === -1) ed.form.outline = shapes[0];
    }
    if ('redraw' in e.target.dataset) render();
    else $('aaDrawing').innerHTML = root.AirspaceGeometryView.drawingHtml(ed.form);
  }

  function onRow(e) {
    var row = e.target.closest('tr[data-key]');
    if (row && (e.type === 'click' || e.key === 'Enter')) open(row.dataset.key);
  }

  function start() {
    var user = getUser(), btn = $('loginBtn');
    if (token && user) { btn.textContent = (user.name || 'USER').toUpperCase() + ' ⏻'; btn.classList.add('login-btn--logout'); btn.onclick = logout; }
    if (!token || !isBookingAdminRole(token)) { $('aaDenied').style.display = ''; return; }
    $('aaMain').style.display = '';
    $('aaTheater').addEventListener('change', function () { theater = this.value; close(); renderTable(); });
    $('aaReload').addEventListener('click', load);
    $('aaCreate').addEventListener('click', openNew);
    $('aaTable').addEventListener('click', onRow);
    $('aaTable').addEventListener('keydown', onRow);
    $('aaEditor').addEventListener('click', onClick);
    $('aaEditor').addEventListener('change', onChange);
    load();
  }
  start();
})(window);
