'use strict';
/* weather-admin.html: what the next restart flies, and an admin's change to it (/api/weather/admin, /api/weather/request). */
(function (root) {
  var Form = root.WeatherForm, View = root.WeatherView, Codes = root.WeatherCodes;
  var READ_EVERY_MS = 30000, READ_PENDING_MS = 3000;
  var SOURCES = { AUTO: 'AUTO', REROLL: 'RE-ROLL', ADMIN: 'ADMIN' };
  var $ = function (id) { return document.getElementById(id); };
  var form = $('wxForm'), answer = null, filled = false, timer = null;

  function values() { return Object.fromEntries(new FormData(form)); }
  function fill(fields) {
    for (var name in fields) if (form.elements[name]) form.elements[name].value = fields[name];
    check();
  }
  function automatic() { return Form.startOf(null, answer.plan.nextStart); }
  /** The automatic start holds for the scheduled restart only, so it is never shown without that time. */
  function autoText() { return 'AUTO ' + automatic().time.replace(':', '') + 'L AT ' + Codes.hhmm(answer.plan.nextStart.realMs) + 'Z'; }
  function chosen() { return answer.presets.find(function (p) { return p.key === form.elements.preset.value; }) || null; }

  function check() {
    var preset = chosen(), range = Form.baseRange(preset), problem = Form.problem(values(), preset);
    form.elements.base.disabled = !preset;
    $('wxBaseRange').textContent = range ? Form.rangeText(range) : 'N/A';
    $('wxProblem').textContent = problem || '';
    $('wxApply').disabled = problem !== null;
    return problem === null;
  }

  function facts() {
    var start = answer.plan.nextStart.realMs, minutes = Math.floor((start - Date.now()) / 60000);
    $('wxFacts').innerHTML = View.dim('Next restart', Codes.dayMonth(start) + ' ' + Codes.hhmm(start) + 'Z') +
      View.dim('In', minutes < 0 ? 'NO NEW PLAN' : Math.floor(minutes / 60) + ':' + Codes.pad(minutes % 60), minutes < 0) +
      View.dim('Active mission', answer.plan.running.replace('_', ' '), answer.plan.running === 'OTHER') +
      (answer.start ? View.dim('Last start', Codes.dayMonth(answer.start.at) + ' ' + Codes.hhmm(answer.start.at) + 'Z ' + answer.start.mode, answer.start.mode !== 'PACKAGE') : '');
  }

  function render() {
    facts();
    var next = Form.nextOf(answer), day = next.day, set = day !== null && day.source !== 'AUTO';
    $('wxBadge').textContent = next.pending ? 'PENDING' : set ? 'OVERRIDE' : 'AUTO';
    $('wxBadge').classList.toggle('wx-badge--set', next.pending || set);
    $('wxClear').hidden = !set && !next.pending;
    if (day) {
      var d = Form.describe(day), start = Form.startOf(day, answer.plan.nextStart);
      var source = SOURCES[day.source] + (set ? ' ' + Codes.dayMonth(day.at) + ' ' + Codes.hhmm(day.at) + 'Z' + (day.by ? ' ' + day.by : '') : '');
      $('wxNext').innerHTML = View.table('', [['Source', 34], [View.esc(source), 66]], [['Wind', d.wind + ' KT'], ['VIS SM', d.visibility], ['Sky, MSL', d.sky], ['WX', d.weather], ['FG / BR', d.fog],
        ['Temp', d.temperature], ['Altimeter', d.altimeter], ['Start', day.anchor ? start.date + ' ' + start.time.replace(':', '') + 'L' : autoText()]].map(function (r) { return r.map(View.esc); }));
    } else $('wxNext').innerHTML = '<p class="wx-block"><strong>NO PLAN</strong></p>';
    $('wxTafs').innerHTML = Object.keys(answer.tafs).sort().map(function (icao) { return '<p class="wx-taf">' + View.esc(answer.tafs[icao] || 'TAF ' + icao + ' NIL') + '</p>'; }).join('');
    $('wxOutlook').innerHTML = View.table('wx-area', [['Date', 20], ['Wind', 22], ['VIS', 13], ['Sky, MSL', 29], ['WX', 16]], next.after.map(function (one) {
      var o = Form.describe(one);
      return [Codes.dayMonth(Date.parse(one.date)), o.wind, o.visibility, o.sky, o.weather === 'NIL' ? '-' : o.weather].map(View.esc);
    }));
    if (!filled && day) {
      form.elements.preset.innerHTML = '<option value="">No clouds</option>' + answer.presets.map(function (p) { return '<option value="' + View.esc(p.key) + '">' + View.esc(Form.presetName(p)) + '</option>'; }).join('');
      $('wxReady').innerHTML = Form.ready(answer.presets).map(function (r) { return '<button type="button" class="wx-btn" aria-pressed="false">' + r.name + '</button>'; }).join('');
      $('wxDefault').textContent = 'Empty = ' + autoText();
      fill(Form.fromDay(day, answer.plan.nextStart));
      filled = true;
    }
    clearTimeout(timer);
    timer = setTimeout(read, next.pending ? READ_PENDING_MS : READ_EVERY_MS);
  }

  async function call(path, body) {
    var res = await fetch('/api/weather/' + path, body ? { method: 'POST', headers: authHeaders(getToken(), { 'Content-Type': 'application/json' }), body: JSON.stringify(body) } : { headers: authHeaders() });
    var said = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(said.detail || said.error || 'HTTP ' + res.status);
    return said;
  }

  async function read() {
    try {
      answer = await call('admin');
      $('wxNotice').textContent = '';
      $('wxPanels').hidden = false;
      render();
    } catch (err) {
      $('wxNotice').textContent = 'NO ANSWER: ' + err.message.toUpperCase();
      clearTimeout(timer);
      timer = setTimeout(read, READ_EVERY_MS);
    }
  }

  async function send(body) {
    try {
      await call('request', body);
      await read();
    } catch (err) {
      $('wxProblem').textContent = err.message.toUpperCase();
    }
  }

  function press(name) { $('wxReady').querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.textContent === name)); }); }

  if (!isBookingAdminRole(getToken())) { $('wxDenied').hidden = false; return; }
  form.addEventListener('input', function () { press(null); check(); });
  form.addEventListener('submit', function (e) { e.preventDefault(); if (check()) send(Form.toRequest(values())); });
  $('wxReady').addEventListener('click', function (e) {
    var picked = Form.ready(answer.presets).find(function (r) { return r.name === e.target.textContent; });
    if (picked) { fill(picked); press(picked.name); }
  });
  $('wxReroll').addEventListener('click', function () { send({ kind: 'REROLL' }); });
  $('wxClear').addEventListener('click', function () { send({ kind: 'AUTO' }); });
  setInterval(function () { if (answer) facts(); }, 10000);
  read();
})(window);
