/* ── External links ── */
(function() {
  function setLink(id, url) { var el = document.getElementById(id); if (el && url) el.href = url; }
  setLink('footerDiscordLink', typeof DISCORD_URL !== 'undefined' ? DISCORD_URL : null);
  setLink('footerWikiLink',   typeof WIKI_URL    !== 'undefined' ? WIKI_URL    : null);
  setLink('footerGithubLink', typeof GITHUB_URL  !== 'undefined' ? GITHUB_URL  : null);
})();

/* getToken, loginWithCasdoor, isAdminRole, isBookingAdminRole, getUser, logout, esc
   provided by /js/auth.js */

/* ════════════════════════════════════════════════════════════
   STATE
════════════════════════════════════════════════════════════ */
var currentToken   = getToken();
var bkResources    = { ranges: [], controllers: [], notifyChannelId: '' };
var bkBookings     = [];
var bkAirspaces    = null;   /* GET /api/airspaces: [{key, record, version}]; null: no answer yet */
var bkEditing      = null;   /* the airspace booking the form is changing */
var bkAirspaceSot  = { state: 'OK', asOf: null };   /* GET /api/bookings: the SOT's answer for airspace bookings */
var bkAdminOpen    = false;
var bkShowPast     = false;
var bkTickTimer    = null;
var bkRefetchTimer = null;

var BK_SOON_THRESHOLD_MS = 60 * 60 * 1000; /* "starting soon" window: 1 hour */
var BK_STATE_RANK = { live: 0, soon: 1, upcoming: 2, past: 3 };

/* ════════════════════════════════════════════════════════════
   INIT
════════════════════════════════════════════════════════════ */
(function() {
  var user = getUser();
  var btn  = document.getElementById('loginBtn');
  if (btn) {
    if (user && currentToken) {
      btn.textContent = (user.name || 'USER').toUpperCase() + ' ⏻';
      btn.title       = 'Click to log out';
      btn.classList.add('login-btn--logout');
      btn.onclick = logout;
    }
  }

  if (!currentToken) {
    document.getElementById('bkLoginPrompt').style.display = '';
  } else {
    document.getElementById('bkMain').style.display = '';
    if (isBookingAdminRole(currentToken)) {
      document.getElementById('bkAdminToggleBtn').style.display = '';
      document.getElementById('bkAirspaceAdminLink').style.display = '';
    }
    bkPrefillDates();
    bkLoadAll();
    bkTickTimer    = setInterval(bkTick, 30 * 1000);
    bkRefetchTimer = setInterval(bkLoadAll, 60 * 1000);
  }
})();

/* Re-renders time-sensitive parts of the page from already-fetched state
   (no network call) so relative labels, status colors and the clock stay
   current between refetches */
function bkTick() {
  bkRenderStatusBar();
  bkRenderBoard();
}

/* Prefill both date fields with today's date (UTC/Zulu), since same-day
   bookings are the overwhelming majority of entries */
function bkPrefillDates() {
  var today = new Date().toISOString().slice(0, 10);
  document.getElementById('bkFormStartDate').value = today;
  document.getElementById('bkFormEndDate').value   = today;
}

/* ── Hamburger ── */
(function() {
  var hamburger = document.getElementById('hamburgerBtn');
  var nav       = document.getElementById('mainNav');
  if (!hamburger || !nav) return;
  function closeNav() {
    nav.classList.remove('nav-open');
    hamburger.classList.remove('open');
    hamburger.setAttribute('aria-expanded', 'false');
  }
  hamburger.addEventListener('click', function() {
    var open = nav.classList.toggle('nav-open');
    hamburger.classList.toggle('open', open);
    hamburger.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  nav.querySelectorAll('.nav-link').forEach(function(link) {
    link.addEventListener('click', closeNav);
  });
})();

/* ════════════════════════════════════════════════════════════
   LOAD
════════════════════════════════════════════════════════════ */
function bkAuthHeaders(withJson) {
  var h = authHeaders(currentToken);
  if (withJson) h['Content-Type'] = 'application/json';
  return h;
}

function bkGet(url) {
  return fetch(url, { headers: bkAuthHeaders() }).then(function(r) { return r.json().then(function(j) { return { ok: r.ok, body: j }; }); });
}

function bkLoadAll() {
  return Promise.all([bkGet('/api/booking-resources'), bkGet('/api/bookings'), bkGet('/api/airspaces')]).then(function(results) {
    if (results[0].ok) bkResources = results[0].body;
    if (results[1].ok) {
      bkBookings    = results[1].body.bookings;
      bkAirspaceSot = results[1].body.airspace;
    }
    if (results[2].ok) bkAirspaces = results[2].body.airspaces;
    bkRenderAll();
  }).catch(function() {});
}

function bkRenderAll() {
  bkOnFormTypeChange();
  bkRenderStatusBar();
  bkRenderBoard();
  if (bkAdminOpen) bkRenderAdminPanel();
}

function bkAirspaceDef(ref) {
  var row = (bkAirspaces || []).filter(function(a) { return a.key === BookingAirspace.keyOf(ref); })[0];
  return row ? row.record : null;
}

function bkOnShowPastToggle() {
  bkShowPast = document.getElementById('bkShowPastToggle').checked;
  bkRenderBoard();
}

/* ════════════════════════════════════════════════════════════
   ADMIN PANEL — manage ranges & controller positions
════════════════════════════════════════════════════════════ */
function bkToggleAdminPanel() {
  bkAdminOpen = !bkAdminOpen;
  var panel = document.getElementById('bkAdminPanel');
  panel.style.display = bkAdminOpen ? '' : 'none';
  if (bkAdminOpen) bkRenderAdminPanel();
}

function bkRenderAdminPanel() {
  var panel = document.getElementById('bkAdminPanel');
  if (!panel) return;

  var rangeItems = bkResources.ranges.length ? bkResources.ranges.map(function(r) {
    return '<div class="bk-list-item">' +
      '<div class="bk-list-item-meta"><b>' + esc(r.name) + '</b> &middot; ' + esc(r.frequency) + ' &middot; ' + r.minAltitude + '&ndash;' + r.maxAltitude + 'ft</div>' +
      '<div class="bk-list-item-actions">' +
        '<button class="bk-link-btn" onclick="bkOpenRangeModal(\'' + esc(r.id) + '\')">EDIT</button>' +
        '<button class="bk-link-btn bk-link-btn--danger" onclick="bkDeleteRange(\'' + esc(r.id) + '\')">DELETE</button>' +
      '</div></div>';
  }).join('') : '';

  var ctrlItems = bkResources.controllers.map(function(c) {
    return '<div class="bk-list-item">' +
      '<div class="bk-list-item-meta"><b>' + esc(c.name) + '</b> &middot; ' + esc(c.frequency) + '</div>' +
      '<div class="bk-list-item-actions">' +
        '<button class="bk-link-btn" onclick="bkOpenCtrlModal(\'' + esc(c.id) + '\')">EDIT</button>' +
        '<button class="bk-link-btn bk-link-btn--danger" onclick="bkDeleteController(\'' + esc(c.id) + '\')">DELETE</button>' +
      '</div></div>';
  }).join('') || '<div class="bk-empty">No controller positions configured yet.</div>';

  panel.innerHTML =
    '<div class="bk-admin-label"><span>MANAGE CONTROLLER POSITIONS</span></div>' +
    '<div class="bk-admin-body">' +
      '<div class="bk-admin-sub-label">AIRSPACES</div>' +
      '<div style="margin-top:4px"><a class="btn btn-ghost" style="font-size:9px;padding:6px 16px" href="/airspace-admin.html">MANAGE AIRSPACES</a></div>' +
      (rangeItems ? '<div class="bk-admin-sub-label">LEGACY RANGES</div>' + rangeItems : '') +
      '<div class="bk-admin-sub-label">CONTROLLER POSITIONS</div>' +
      ctrlItems +
      '<div style="margin-top:8px"><button class="btn btn-ghost" style="font-size:9px;padding:6px 16px" onclick="bkOpenCtrlModal()">+ ADD CONTROLLER POSITION</button></div>' +
      '<div class="bk-admin-sub-label">DISCORD NOTIFICATIONS</div>' +
      '<div class="form-row">' +
        '<div class="form-group">' +
          '<label class="form-label" for="bkNotifyChInput">DISCORD NOTIFY CHANNEL ID</label>' +
          '<input class="form-input" id="bkNotifyChInput" type="text" maxlength="32" placeholder="e.g. 123456789012345678" value="' + esc(bkResources.notifyChannelId || '') + '" autocomplete="off">' +
        '</div>' +
        '<div style="align-self:flex-end">' +
          '<button class="btn btn-primary" style="font-size:9px;padding:8px 16px" onclick="bkSaveNotifyChannel()">SAVE</button>' +
        '</div>' +
      '</div>' +
      '<div class="form-error"   id="bkNotifyError"   style="display:none"></div>' +
      '<div class="form-success" id="bkNotifySuccess" style="display:none"></div>' +
    '</div>';
}

/* ── Range CRUD ── */
function bkOpenRangeModal(id) {
  var overlay = document.getElementById('bkRangeModalOverlay');
  var title   = document.getElementById('bkRangeModalTitle');
  var errEl   = document.getElementById('bkRangeModalError');
  errEl.style.display = 'none';
  var range = id ? bkResources.ranges.find(function(r) { return r.id === id; }) : null;

  document.getElementById('bkRangeEditId').value = id || '';
  document.getElementById('bkRangeId').value      = range ? range.id : '';
  document.getElementById('bkRangeId').disabled   = Boolean(range);
  document.getElementById('bkRangeName').value    = range ? range.name : '';
  document.getElementById('bkRangeFreq').value    = range ? range.frequency : '';
  document.getElementById('bkRangeMin').value     = range ? range.minAltitude : '';
  document.getElementById('bkRangeMax').value     = range ? range.maxAltitude : '';
  title.textContent = range ? 'EDIT RANGE' : 'ADD RANGE';
  overlay.style.display = '';
}

function bkCloseRangeModal() {
  document.getElementById('bkRangeModalOverlay').style.display = 'none';
}

function bkSubmitRange() {
  var editId = document.getElementById('bkRangeEditId').value;
  var errEl  = document.getElementById('bkRangeModalError');
  errEl.style.display = 'none';

  var data = {
    id:          document.getElementById('bkRangeId').value.trim(),
    name:        document.getElementById('bkRangeName').value.trim(),
    frequency:   document.getElementById('bkRangeFreq').value.trim(),
    minAltitude: Number(document.getElementById('bkRangeMin').value),
    maxAltitude: Number(document.getElementById('bkRangeMax').value),
  };
  if (!data.id || !data.name || !data.frequency) {
    errEl.textContent = 'ID, name and frequency are required.';
    errEl.style.display = '';
    return;
  }

  var url    = editId ? '/api/booking-resources/ranges/' + encodeURIComponent(editId) : '/api/booking-resources/ranges';
  var method = editId ? 'PUT' : 'POST';
  fetch(url, { method: method, headers: bkAuthHeaders(true), body: JSON.stringify(data) })
    .then(function(r) { return r.json().then(function(j) { return { ok: r.ok, body: j }; }); })
    .then(function(res) {
      if (!res.ok) { errEl.textContent = res.body.error || 'Save failed.'; errEl.style.display = ''; return; }
      bkCloseRangeModal();
      bkLoadAll();
    })
    .catch(function() { errEl.textContent = 'Network error — please try again.'; errEl.style.display = ''; });
}

function bkDeleteRange(id) {
  if (!confirm('Delete range "' + id + '"? Any bookings on it will also be removed.')) return;
  fetch('/api/booking-resources/ranges/' + encodeURIComponent(id), { method: 'DELETE', headers: bkAuthHeaders() })
    .then(function(r) { return r.json().then(function(j) { return { ok: r.ok, body: j }; }); })
    .then(function(res) { if (!res.ok) { alert(res.body.error || 'Delete failed.'); return; } bkLoadAll(); })
    .catch(function() { alert('Network error — please try again.'); });
}

/* ── Controller position CRUD ── */
function bkOpenCtrlModal(id) {
  var overlay = document.getElementById('bkCtrlModalOverlay');
  var title   = document.getElementById('bkCtrlModalTitle');
  var errEl   = document.getElementById('bkCtrlModalError');
  errEl.style.display = 'none';
  var ctrl = id ? bkResources.controllers.find(function(c) { return c.id === id; }) : null;

  document.getElementById('bkCtrlEditId').value = id || '';
  document.getElementById('bkCtrlId').value      = ctrl ? ctrl.id : '';
  document.getElementById('bkCtrlId').disabled   = Boolean(ctrl);
  document.getElementById('bkCtrlName').value    = ctrl ? ctrl.name : '';
  document.getElementById('bkCtrlFreq').value    = ctrl ? ctrl.frequency : '';
  title.textContent = ctrl ? 'EDIT CONTROLLER POSITION' : 'ADD CONTROLLER POSITION';
  overlay.style.display = '';
}

function bkCloseCtrlModal() {
  document.getElementById('bkCtrlModalOverlay').style.display = 'none';
}

function bkSubmitController() {
  var editId = document.getElementById('bkCtrlEditId').value;
  var errEl  = document.getElementById('bkCtrlModalError');
  errEl.style.display = 'none';

  var data = {
    id:        document.getElementById('bkCtrlId').value.trim(),
    name:      document.getElementById('bkCtrlName').value.trim(),
    frequency: document.getElementById('bkCtrlFreq').value.trim(),
  };
  if (!data.id || !data.name || !data.frequency) {
    errEl.textContent = 'ID, name and frequency are required.';
    errEl.style.display = '';
    return;
  }

  var url    = editId ? '/api/booking-resources/controllers/' + encodeURIComponent(editId) : '/api/booking-resources/controllers';
  var method = editId ? 'PUT' : 'POST';
  fetch(url, { method: method, headers: bkAuthHeaders(true), body: JSON.stringify(data) })
    .then(function(r) { return r.json().then(function(j) { return { ok: r.ok, body: j }; }); })
    .then(function(res) {
      if (!res.ok) { errEl.textContent = res.body.error || 'Save failed.'; errEl.style.display = ''; return; }
      bkCloseCtrlModal();
      bkLoadAll();
    })
    .catch(function() { errEl.textContent = 'Network error — please try again.'; errEl.style.display = ''; });
}

function bkDeleteController(id) {
  if (!confirm('Delete controller position "' + id + '"? Any bookings on it will also be removed.')) return;
  fetch('/api/booking-resources/controllers/' + encodeURIComponent(id), { method: 'DELETE', headers: bkAuthHeaders() })
    .then(function(r) { return r.json().then(function(j) { return { ok: r.ok, body: j }; }); })
    .then(function(res) { if (!res.ok) { alert(res.body.error || 'Delete failed.'); return; } bkLoadAll(); })
    .catch(function() { alert('Network error — please try again.'); });
}

function bkSaveNotifyChannel() {
  var input = document.getElementById('bkNotifyChInput');
  var errEl = document.getElementById('bkNotifyError');
  var okEl  = document.getElementById('bkNotifySuccess');
  errEl.style.display = 'none';
  okEl.style.display  = 'none';

  fetch('/api/booking-resources/config', { method: 'PUT', headers: bkAuthHeaders(true), body: JSON.stringify({ notifyChannelId: input.value.trim() }) })
    .then(function(r) { return r.json().then(function(j) { return { ok: r.ok, body: j }; }); })
    .then(function(res) {
      if (!res.ok) { errEl.textContent = res.body.error || 'Save failed.'; errEl.style.display = ''; return; }
      bkResources.notifyChannelId = res.body.notifyChannelId || '';
      okEl.textContent = 'Saved.';
      okEl.style.display = '';
    })
    .catch(function() { errEl.textContent = 'Network error — please try again.'; errEl.style.display = ''; });
}

/* ════════════════════════════════════════════════════════════
   BOOKING FORM: a new booking, or (bkEditing) a change of one
════════════════════════════════════════════════════════════ */
function bkEl(id) { return document.getElementById(id); }

/* Fills a select, keeping what was chosen when it is still there; else its first option. */
function bkFillSelect(id, options, whenNone) {
  var sel = bkEl(id), chosen = sel.value;
  sel.innerHTML = options.map(function(o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('') ||
    '<option value="">' + whenNone + '</option>';
  if (options.some(function(o) { return o[0] === chosen; })) sel.value = chosen;
}

/* With an empty first option: when the chosen one goes away, no other may take its place unseen. */
function bkChoice(options) { return options.length ? [['', '—']].concat(options) : options; }

function bkBookable() { return BookingAirspace.bookable(bkAirspaces || []).map(function(a) { return a.record; }); }
function bkNoAirspaces() { return bkAirspaces ? '— none —' : 'UNAVAILABLE'; }

function bkOnFormTypeChange() {
  var isAirspace = bkEl('bkFormType').value === 'airspace';
  bkEl('bkFormTheaterGroup').style.display = isAirspace ? '' : 'none';
  bkEl('bkFormAirspaceRow').style.display  = isAirspace ? '' : 'none';
  if (!isAirspace) {
    bkFillSelect('bkFormResource', bkChoice(bkResources.controllers.map(function(r) { return [r.id, r.name + ' (' + r.frequency + ')']; })), '— none configured —');
    return;
  }
  var theaters = bkBookable().map(function(d) { return d.theater; }).filter(function(t, i, all) { return all.indexOf(t) === i; });
  bkFillSelect('bkFormTheater', theaters.map(function(t) { return [t, t]; }), bkNoAirspaces());
  bkOnFormTheaterChange();
}

function bkOnFormTheaterChange() {
  var theater = bkEl('bkFormTheater').value;
  var areas = bkBookable().filter(function(d) { return d.theater === theater; });
  bkFillSelect('bkFormResource', bkChoice(areas.map(function(d) { return [d.airspaceId, d.name + ' (' + d.airspaceId + ')']; })), bkNoAirspaces());
  bkOnFormResourceChange();
}

/* The area's own limits, which an empty floor and ceiling stand for. */
function bkOnFormResourceChange() {
  var area = bkEl('bkFormType').value === 'airspace' ? bkAirspaceDef({ theater: bkEl('bkFormTheater').value, airspaceId: bkEl('bkFormResource').value }) : null;
  bkEl('bkFormFloor').placeholder   = area ? AirspaceLimits.formatLimit(area.floor, 'SFC') : '';
  bkEl('bkFormCeiling').placeholder = area ? AirspaceLimits.formatLimit(area.ceiling, 'UNL') : '';
}

/* The form's inputs by the names bookings-airspace.js gives them. */
var BK_FORM = { theater: 'bkFormTheater', airspaceId: 'bkFormResource', startDate: 'bkFormStartDate', startTime: 'bkFormStartTime',
  endDate: 'bkFormEndDate', endTime: 'bkFormEndTime', floor: 'bkFormFloor', ceiling: 'bkFormCeiling', callsigns: 'bkFormCallsigns' };

function bkReadForm() {
  var form = {};
  Object.keys(BK_FORM).forEach(function(k) { form[k] = bkEl(BK_FORM[k]).value; });
  return form;
}

function bkControllerBooking(form) {
  var start = BookingAirspace.composeIso(form.startDate, form.startTime), end = BookingAirspace.composeIso(form.endDate, form.endTime);
  if (!form.airspaceId) return { error: 'Select a resource.' };
  if (!start || !end) return { error: 'START and END need a date and a 4-digit Zulu time.' };
  return { body: { resourceType: 'controller', resourceId: form.airspaceId, startTime: start, endTime: end } };
}

function bkFormMessage(error, success) {
  bkEl('bkFormError').textContent = error || '';
  bkEl('bkFormError').style.display = error ? '' : 'none';
  bkEl('bkFormSuccess').textContent = success || '';
  bkEl('bkFormSuccess').style.display = success ? '' : 'none';
}

function bkSubmitBooking() {
  bkFormMessage();
  var form = bkReadForm(), editing = bkEditing;
  var read = bkEl('bkFormType').value === 'airspace' ? BookingAirspace.fromForm(form) : bkControllerBooking(form);
  if (read.error) { bkFormMessage(read.error); return; }
  if (!editing) { bkSendForm('POST', '/api/bookings', read.body, 'Booked.'); return; }
  var changes = BookingAirspace.changesOf(editing, read.body);
  if (!Object.keys(changes).length) { bkStopEdit(); return; }
  bkSendForm('PUT', '/api/bookings/' + encodeURIComponent(editing.id), changes, 'Changed.');
}

/* What was typed stays until the booking is accepted. */
function bkSendForm(method, url, body, done) {
  var btn = bkEl('bkFormSubmitBtn'), editing = bkEditing;
  btn.disabled = true;
  fetch(url, { method: method, headers: bkAuthHeaders(true), body: JSON.stringify(body) })
    .then(function(r) { return r.json().then(function(j) { return { ok: r.ok, body: j }; }); })
    .then(function(res) {
      btn.disabled = false;
      if (!res.ok) { bkFormMessage(bkRefusalText(res.body, editing ? editing.airspaceRef : body.airspaceRef)); return; }
      if (editing) bkStopEdit(); else bkClearAirspaceFields();
      bkFormMessage('', done);
      bkLoadAll();
    })
    .catch(function() { btn.disabled = false; bkFormMessage('Network error'); });
}

function bkRefusalText(answer, ref) {
  return answer.error + (answer.conflict ? ': ' + BookingConflict.formatBooking(answer.conflict, ref ? bkAirspaceDef(ref) : null) : '');
}

function bkClearAirspaceFields() {
  ['bkFormFloor', 'bkFormCeiling', 'bkFormCallsigns'].forEach(function(id) { bkEl(id).value = ''; });
}

function bkEditBooking(id) {
  var booking = bkBookings.filter(function(b) { return b.id === id; })[0];
  if (!booking) return;
  bkSetEditing(booking);
  bkEl('bkFormType').value = 'airspace';
  bkOnFormTypeChange();
  var form = BookingAirspace.toForm(booking);
  bkEl('bkFormTheater').value = form.theater;
  bkOnFormTheaterChange();
  Object.keys(BK_FORM).forEach(function(k) { bkEl(BK_FORM[k]).value = form[k]; });
  bkOnFormResourceChange();
  bkEl('bkFormLabel').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function bkStopEdit() {
  bkSetEditing(null);
  bkClearAirspaceFields();
  ['bkFormStartTime', 'bkFormEndTime'].forEach(function(id) { bkEl(id).value = ''; });
  bkPrefillDates();
}

/* A booking's area never changes, so its selects are off while it is edited. */
function bkSetEditing(booking) {
  bkEditing = booking;
  bkFormMessage();
  ['bkFormType', 'bkFormTheater', 'bkFormResource'].forEach(function(id) { bkEl(id).disabled = !!booking; });
  bkEl('bkFormLabel').textContent = booking ? 'EDIT BOOKING ' + booking.id : 'NEW BOOKING';
  bkEl('bkFormSubmitBtn').textContent = booking ? 'SAVE' : 'BOOK';
  bkEl('bkFormStopEditBtn').style.display = booking ? '' : 'none';
}

/* ════════════════════════════════════════════════════════════
   STATUS BAR — live clock + at-a-glance counts across all bookings
════════════════════════════════════════════════════════════ */
function bkRenderStatusBar() {
  var el = document.getElementById('bkStatusBar');
  if (!el) return;

  var now = new Date();
  var today = now.toISOString().slice(0, 10);
  var activeNow = 0, todayCount = 0, upcomingCount = 0;
  bkBookings.forEach(function(b) {
    var state = bkBookingState(b);
    if (state === 'live') activeNow++;
    if (state !== 'past' && b.startTime.slice(0, 10) === today) todayCount++;
    if (state === 'soon' || state === 'upcoming') upcomingCount++;
  });

  var clock = now.toISOString().slice(11, 16).replace(':', '') + 'Z';
  el.innerHTML =
    '<span class="bk-statusbar-clock">CURRENT: ' + clock + '</span>' +
    '<span class="bk-statusbar-sep">&middot;</span>' +
    '<span class="bk-statusbar-stat' + (activeNow > 0 ? ' bk-statusbar-stat--live' : '') + '">' + activeNow + ' ACTIVE NOW</span>' +
    '<span class="bk-statusbar-sep">&middot;</span>' +
    '<span class="bk-statusbar-stat">' + todayCount + ' TODAY</span>' +
    '<span class="bk-statusbar-sep">&middot;</span>' +
    '<span class="bk-statusbar-stat">' + upcomingCount + ' UPCOMING</span>';
}

/* ════════════════════════════════════════════════════════════
   TEMPORAL HELPERS
════════════════════════════════════════════════════════════ */
function bkBookingState(b) {
  var now   = new Date();
  var start = new Date(b.startTime);
  var end   = new Date(b.endTime);
  if (now >= start && now < end) return 'live';
  if (now < start) return (start - now) <= BK_SOON_THRESHOLD_MS ? 'soon' : 'upcoming';
  return 'past';
}

function bkCompareBookings(a, b) {
  var pa = BK_STATE_RANK[bkBookingState(a)];
  var pb = BK_STATE_RANK[bkBookingState(b)];
  if (pa !== pb) return pa - pb;
  if (pa === BK_STATE_RANK.past) return new Date(b.endTime) - new Date(a.endTime); /* most recently ended first */
  return new Date(a.startTime) - new Date(b.startTime);
}

function bkDurationStr(ms) {
  var totalMin = Math.max(0, Math.round(ms / 60000));
  var days  = Math.floor(totalMin / 1440);
  var hours = Math.floor((totalMin % 1440) / 60);
  var mins  = totalMin % 60;
  if (days  > 0) return days + 'd ' + hours + 'h';
  if (hours > 0) return mins > 0 ? (hours + 'h ' + mins + 'm') : (hours + 'h');
  return mins + 'm';
}

function bkRelativeLabel(b, state) {
  var now   = new Date();
  var start = new Date(b.startTime);
  var end   = new Date(b.endTime);
  if (state === 'live') return 'NOW &middot; ends in ' + bkDurationStr(end - now);
  if (state === 'past') return 'ended ' + bkDurationStr(now - end) + ' ago';
  return 'in ' + bkDurationStr(start - now);
}

var BK_MONTHS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

/* dateStr is a "YYYY-MM-DD" (UTC) date; returns TODAY/TOMORROW/YESTERDAY or
   a short "MON DD" label, relative to the current UTC date */
function bkDayLabel(dateStr) {
  var today     = new Date().toISOString().slice(0, 10);
  var todayDate = new Date(today   + 'T00:00:00Z');
  var thisDate  = new Date(dateStr + 'T00:00:00Z');
  var diffDays  = Math.round((thisDate - todayDate) / 86400000);
  if (diffDays === 0)  return 'TODAY';
  if (diffDays === 1)  return 'TOMORROW';
  if (diffDays === -1) return 'YESTERDAY';
  var d = thisDate.getUTCDate();
  return BK_MONTHS[thisDate.getUTCMonth()] + ' ' + (d < 10 ? '0' + d : d);
}

/* Day-collapsed Zulu window display: "TODAY · 1900–2030Z" for the common
   same-day case, falling back to two full day-labeled times otherwise */
function bkFmtWindow(startIso, endIso) {
  var startDate = startIso.slice(0, 10);
  var endDate   = endIso.slice(0, 10);
  var startHHMM = startIso.slice(11, 16).replace(':', '');
  var endHHMM   = endIso.slice(11, 16).replace(':', '');
  if (startDate === endDate) {
    return bkDayLabel(startDate) + ' &middot; ' + startHHMM + '&ndash;' + endHHMM + 'Z';
  }
  return bkDayLabel(startDate) + ' ' + startHHMM + 'Z &rarr; ' + bkDayLabel(endDate) + ' ' + endHHMM + 'Z';
}

/* ════════════════════════════════════════════════════════════
   BOARD
════════════════════════════════════════════════════════════ */
function bkRenderBoard() {
  document.getElementById('bkSotNotice').innerHTML = bkSotNoticeHtml();
  bkRenderResourceList('bkAirspacesBoard', BookingAirspace.cards(bkAirspaces || [], bkBookings), 'airspace');
  document.getElementById('bkLegacyWrap').style.display = bkResources.ranges.length ? '' : 'none';
  if (bkResources.ranges.length) bkRenderResourceList('bkRangesBoard', bkResources.ranges, 'range');
  bkRenderResourceList('bkControllersBoard', bkResources.controllers, 'controller');
}

/* OLD: the last answer the SOT gave; UNAVAILABLE: none at all. */
function bkSotNoticeHtml() {
  var text = bkAirspaceSot.state === 'OLD' ? 'Airspace bookings OLD, as of ' + bkFmtZ(bkAirspaceSot.asOf)
    : bkAirspaceSot.state === 'UNAVAILABLE' ? 'Airspace bookings unavailable' : '';
  return text ? '<div class="bk-empty">' + esc(text) + '</div>' : '';
}

/* Who booked it and, for an airspace, its block and callsigns. */
function bkMetaHtml(b, type, resource) {
  var parts = [esc(b.bookedBy.name || '—')];
  var block = type === 'airspace' ? AirspaceLimits.formatBookedBlock(b, resource.area) : type === 'range' ? b.altitude + 'ft' : '';
  if (block) parts.push('<span class="bk-booking-alt">' + esc(block) + '</span>');
  if (type === 'airspace' && b.callsigns.length) parts.push(esc(b.callsigns.join(', ')));
  return parts.join(' &middot; ');
}

/* An airspace booking that is over stays as it was. */
function bkRowButtonsHtml(b, type, state) {
  var id = esc(String(b.id));
  if (type === 'airspace' && state === 'past') return '';
  return '<div class="bk-list-item-actions">' +
    (type === 'airspace' ? '<button class="bk-link-btn" onclick="bkEditBooking(\'' + id + '\')">EDIT</button>' : '') +
    '<button class="bk-link-btn bk-link-btn--danger" onclick="bkCancelBooking(\'' + id + '\')">CANCEL</button></div>';
}

function bkRenderResourceList(elId, resources, type) {
  var el = document.getElementById(elId);
  if (!el) return;
  if (!resources.length) {
    el.innerHTML = '<div class="bk-empty">None configured yet.</div>';
    return;
  }
  var user    = getUser();
  var isAdmin = isBookingAdminRole(currentToken);
  var today   = new Date().toISOString().slice(0, 10);

  el.innerHTML = resources.map(function(resource) {
    var allBookings = bkBookings.filter(function(b) {
      if (b.resourceType !== type) return false;
      return type === 'airspace' ? BookingAirspace.keyOf(b.airspaceRef) === resource.id : b.resourceId === resource.id;
    });

    var liveCount  = 0;
    var todayCount = 0;
    var liveOccupant = null;
    allBookings.forEach(function(b) {
      var state = bkBookingState(b);
      if (state === 'live') { liveCount++; liveOccupant = b; }
      if (state !== 'past' && b.startTime.slice(0, 10) === today) todayCount++;
    });

    var chip = type === 'controller'
      ? (liveCount > 0
          ? '<span class="bk-resource-chip bk-resource-chip--occupied">OCCUPIED &middot; ' + esc(liveOccupant.bookedBy.name || '—') + '</span>'
          : '<span class="bk-resource-chip bk-resource-chip--free">FREE NOW</span>')
      : (liveCount > 0
          ? '<span class="bk-resource-chip bk-resource-chip--occupied">' + liveCount + ' ACTIVE NOW</span>'
          : '<span class="bk-resource-chip bk-resource-chip--free">FREE NOW</span>');
    chip += '<span class="bk-badge">' + todayCount + ' today</span>';

    var badges = chip;
    if (type === 'airspace') badges += '<span class="bk-badge">' + esc(resource.theater) + '</span>' + (resource.band ? '<span class="bk-badge">' + esc(resource.band) + '</span>' : '');
    if (resource.frequency) badges += '<span class="bk-badge">' + esc(resource.frequency) + '</span>';
    if (type === 'range') badges += '<span class="bk-badge">' + resource.minAltitude + '&ndash;' + resource.maxAltitude + 'ft</span>';

    var visible = allBookings.filter(function(b) { return bkShowPast || bkBookingState(b) !== 'past'; })
      .slice().sort(bkCompareBookings);

    var rows = visible.map(function(b) {
      var state     = bkBookingState(b);
      var isOwner   = user && b.bookedBy && user.sub === b.bookedBy.sub;
      var canChange = isOwner || isAdmin;
      return '<div class="bk-booking-row bk-booking-row--' + state + '">' +
        '<div>' +
          '<div class="bk-booking-window">' + bkFmtWindow(b.startTime, b.endTime) +
            ' <span class="bk-status-badge bk-status-badge--' + state + '">' + bkRelativeLabel(b, state) + '</span>' +
          '</div>' +
          '<div class="bk-booking-meta">' + bkMetaHtml(b, type, resource) + '</div>' +
        '</div>' +
        (canChange ? bkRowButtonsHtml(b, type, state) : '') +
      '</div>';
    }).join('') || '<div class="bk-booking-empty">No bookings yet.</div>';

    return '<div class="bk-resource-card">' +
      '<div class="bk-resource-header">' +
        '<div class="bk-resource-name">' + esc(resource.name) + '</div>' +
        '<div class="bk-resource-badges">' + badges + '</div>' +
      '</div>' +
      '<div class="bk-resource-body">' + rows + '</div>' +
    '</div>';
  }).join('');
}

function bkCancelBooking(id) {
  if (!confirm('Cancel this booking?')) return;
  fetch('/api/bookings/' + encodeURIComponent(id), { method: 'DELETE', headers: bkAuthHeaders() })
    .then(function(r) { return r.json().then(function(j) { return { ok: r.ok, body: j }; }); })
    .then(function(res) {
      if (!res.ok) { alert(res.body.error || 'Cancel failed.'); return; }
      if (bkEditing && bkEditing.id === id) bkStopEdit();
      bkLoadAll();
    })
    .catch(function() { alert('Network error — please try again.'); });
}

/* ════════════════════════════════════════════════════════════
   UTILITY
════════════════════════════════════════════════════════════ */
function bkFmtZ(iso) {
  if (!iso) return '—';
  return iso.slice(0, 16).replace('T', ' ') + 'Z';
}

