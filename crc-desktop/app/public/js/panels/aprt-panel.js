'use strict';
import { markEfspChanged, onEfspChanged } from './efsp/efsp-change-bus.js';
import { _setAprtRwyTrueDeg, _setAprtSelectedApt, _aprtSelectedApt, _aprtRwyTrueDeg } from '../view-state.js';
import { _syncAuthHeaders, sendToSync } from '../sync.js';
import { escapeHtml } from '../html-escape.js';
import { currentTheaterFacts, magneticVariationAt, requestTrueFromMagnetic } from '../magnetic.js';
import { getUserCoalition } from '../iff.js';
import { facilityRunwayTrueDeg } from './aprt-runway.js';
import {
  atisFreqProblem, atisFrequencySetMessage, atisInputText, atisInUseElsewhere, atisInUseText, atisRecordHz, atisRecordOf,
  atisRecordsMark,
} from './aprt-atis-freqs.js';
import { refusalSentence } from './efsp/panel/refusal.js';
import { getAllEfspRunwayStatuses } from './efsp/runway-status-state.js';
import { applyAprtEditable, aprtKeyOf, reselectAirports } from './aprt-airport.js';

import { atisActive, missionData } from '../picture.js';
import { saveSettings, settings } from '../settings.js';

// ── APRT / Theater side panel ─────────────────────────────────────────────
// Split out of the former ui.js "god file" (history). It was the single
// largest chunk of ui.js (~625 of its 2234 lines) — airport reference card,
// manual weather entry, ATIS build/transmit/loop, and a read-only line of
// theater facts. Nothing about the theater is a setting any more: crc-sync
// applies the UTC offset (docs/adr/0079) and owns the transition altitude and
// magnetic variation (docs/adr/0085), all from the source of truth's theaters (docs/adr/0170).

// The APRT panel's runway in true, for the extended AP-radar centerline
// (geojson.js buildExtendedCenterline()). Cached rather than read from the DOM
// every map-update tick. A runway end a Facility describes is drawn on its
// TRUE heading from the runway-status record (crc-sync docs/adr/0139,
// aprt-runway.js): the runway number is only a rounded magnetic name (Incirlik's
// 05 is 050 magnetic but 052.7 true, 3 degrees off if read as 050). An airfield
// no Facility describes falls back to the number times ten as magnetic,
// converted by crc-sync (its docs/adr/0085 — a typed magnetic value is never
// converted in the client); no centerline is drawn until it answers.
let _aprtRwyHeading = null;  // magnetic, from the runway number (the fallback)
let _aprtRwyReq = 0;

/** Test seam: the selected airfield and its runway's true bearing, as a click and crc-sync's answer set them. */
export function _setAprtRunwayForTest(apt, trueDeg) { _setAprtSelectedApt(apt); _setAprtRwyTrueDeg(trueDeg); }

export function _updateAprtRwyHeading() {
  const raw = ((document.getElementById('aprt-atis-rwy') || {}).value || '').toUpperCase().trim();
  const m = raw.match(/^(\d{1,2})([LRC]?)$/);
  _aprtRwyHeading = m ? parseInt(m[1], 10) * 10 : null;
  const req = ++_aprtRwyReq;
  const apt = _aprtSelectedApt;
  const facilityTrue = facilityRunwayTrueDeg(apt, raw, getAllEfspRunwayStatuses());
  _setAprtRwyTrueDeg(facilityTrue);
  if (facilityTrue == null && _aprtRwyHeading != null && apt) {
    requestTrueFromMagnetic(_aprtRwyHeading, apt.lat, apt.lon).then((t) => {
      if (req !== _aprtRwyReq) return; // a newer entry replaced it
      _setAprtRwyTrueDeg(t);
      markEfspChanged('map');
    });
  }
  markEfspChanged('map');
}

// Per-app-session id so crc-sync can tell "my own next 5s loop tick" apart
// from a different controller's client transmitting on the same frequency.
const _atisOwnerId = crypto.randomUUID();

// Set once initAprtPanel() has run (it only ever runs once — see dock.js's
// mountExistingPanel), to whatever closure there recomputes the ATIS status
// line from `atisActive` (the live "who's transmitting where" list synced
// from crc-sync — see app.js's 'atis' case). Left null until the panel has
// been opened at least once this session; _updateAprtRefCard()'s call below
// is then just a no-op, which is fine since there's no ATIS status row
// visible to update yet either.
let _atisLiveRefresh = null;

// Dark cockpit: an ATIS frequency input stays grey unless its value is wrong for its band (aprt-atis-freqs.js), or
// crc-sync refused it (the refusal stays on the input, in amber, until it is typed in again).
// When the records are not OK the inputs are greyed with a grey UNAVAILABLE (NONE) or keep their last values greyed
// (OLD), atisRecordsMark; a problem's amber and its title win over that.
function _markAtisFreqProblem($el, band, refused = null) {
  if (!$el) return;
  const problem = refused || atisFreqProblem($el.value, band);
  const mark = atisRecordsMark();
  if ($el.dataset.placeholder === undefined) $el.dataset.placeholder = $el.placeholder;
  $el.placeholder = mark && mark.placeholder ? mark.placeholder : $el.dataset.placeholder;
  $el.classList.toggle('aprt-atis-freq-stale', mark != null);
  $el.classList.toggle('aprt-atis-freq-bad', problem != null);
  $el.title = problem || (mark ? mark.title : '');
}

// The ATIS frequency inputs (docs/wip/DES-SSOT-P05-FREQ.md §5.4): each change sends aptAtisFrequencySet, answered by
// apt-atis-frequency-ack. The sends waiting for theirs, by requestId: the input and its band.
const _atisFreqSends = new Map();

function _sendAtisFrequency($el, band) {
  const msg = atisFrequencySetMessage(aprtKeyOf(_aprtSelectedApt), band, $el.value, crypto.randomUUID());
  if (!msg) return;
  _atisFreqSends.set(msg.requestId, { $el, band });
  sendToSync(msg);
}

/** app.js's 'apt-atis-frequency-ack': a refusal marks its input; the value itself comes with the next apt-config. */
export function applyAptAtisFrequencyAck(msg) {
  const sent = msg && _atisFreqSends.get(msg.requestId);
  if (!sent) return;
  _atisFreqSends.delete(msg.requestId);
  _markAtisFreqProblem(sent.$el, sent.band, msg.ok ? null : refusalSentence(msg.reason, msg.detail));
}

/** Shows the selected airport's ATIS records in the inputs, skipping the one being typed in. */
function _showAtisRecords(key, active = null) {
  const record = atisRecordOf(key);
  const $f = document.getElementById('aprt-atis-freq');
  const $vf = document.getElementById('aprt-atis-vhf-freq');
  if ($f && active !== $f) { $f.value = atisInputText(record.uhf); _markAtisFreqProblem($f, 'UHF'); }
  if ($vf && active !== $vf) { $vf.value = atisInputText(record.vhf); _markAtisFreqProblem($vf, 'VHF'); }
}

// Best-effort release of this client's ATIS at `icao` (crc-sync cancels each in-flight call on its frequencies).
function _postAtisStop(icao) {
  if (!icao) return;
  fetch('/api/atis-transmit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ..._syncAuthHeaders() },
    body: JSON.stringify({ stop: true, icao, ownerId: _atisOwnerId }),
  }).catch(() => {});
}

export function _updateAprtRefCard() {
  const $card = document.getElementById('aprt-ref-card');
  if (!$card) return;

  const apt = _aprtSelectedApt;
  if (!apt) { $card.style.display = 'none'; return; }
  $card.style.display = 'block';

  const wx       = _aprtLastFetchedWx;
  const key      = aprtKeyOf(apt);
  const manualWx = (key && settings.aprtManualWx && settings.aprtManualWx[key]) || {};

  // Header
  document.getElementById('aprt-ref-name').textContent = apt.name || apt.icao;
  const $icaoBadge = document.getElementById('aprt-ref-icao');
  if ($icaoBadge) $icaoBadge.textContent = (apt.icao && apt.name) ? apt.icao : '';

  // Weather (from gRPC)
  const $wind = document.getElementById('aprt-ref-wind');
  const $qnh  = document.getElementById('aprt-ref-qnh');
  const $temp = document.getElementById('aprt-ref-temp');
  if (wx) {
    // Tower readout: magnetic wind, converted by crc-sync (decisions H76).
    const windDir = wx.windFromMagnetic == null ? '---' : String(wx.windFromMagnetic).padStart(3, '0');
    const inhg    = (wx.pressureHpa / 33.8639).toFixed(2);
    if ($wind) {
      $wind.textContent = `${windDir}°M @ ${wx.windKt} kt`;
      $wind.title = wx.windFromTrue == null ? '' : `Magnetic. True: ${String(wx.windFromTrue).padStart(3, '0')}°T`;
      $wind.className = 'aprt-ref-v';
    }
    if ($qnh)  { $qnh.textContent  = `${wx.pressureHpa} hPa  /  ${inhg} inHg`; $qnh.className = 'aprt-ref-v'; }
    if ($temp) { $temp.textContent = `${wx.tempC > 0 ? '+' : ''}${wx.tempC}°C`; $temp.className = 'aprt-ref-v'; }
  } else {
    if ($wind) { $wind.textContent = '—'; $wind.className = 'aprt-ref-v dim'; }
    if ($qnh)  { $qnh.textContent  = '—'; $qnh.className  = 'aprt-ref-v dim'; }
    if ($temp) { $temp.textContent = '—'; $temp.className = 'aprt-ref-v dim'; }
  }

  // VIS (manual)
  const $vis = document.getElementById('aprt-ref-vis');
  if ($vis) {
    const visVal = manualWx.vis !== '' && manualWx.vis != null ? manualWx.vis : null;
    $vis.textContent = visVal != null ? `${visVal} km` : '—';
    $vis.className   = visVal != null ? 'aprt-ref-v' : 'aprt-ref-v dim';
  }

  // Cloud layers (manual)
  const $cldRows = document.getElementById('aprt-ref-cld-rows');
  if ($cldRows) {
    const CLOUD_LABELS = { SKC:'SKC', FEW:'FEW', SCT:'SCT', BKN:'BKN', OVC:'OVC' };
    const clouds = (manualWx.clouds || []).filter(c => c.cover);
    if (clouds.length === 0) {
      $cldRows.innerHTML = '<div class="aprt-ref-row"><span class="aprt-ref-k">CLD</span><span class="aprt-ref-v dim">—</span></div>';
    } else {
      $cldRows.replaceChildren(...clouds.map((c, i) => {
        const row = document.createElement('div');
        row.className = 'aprt-ref-row';
        const k = document.createElement('span');
        k.className = 'aprt-ref-k';
        k.textContent = i === 0 ? 'CLD' : '';
        const v = document.createElement('span');
        v.className = 'aprt-ref-v';
        v.textContent = (CLOUD_LABELS[c.cover] || c.cover) + (c.base ? ' ' + Number(c.base).toLocaleString() + ' ft' : '');
        row.append(k, v);
        return row;
      }));
    }
  }

  // ATIS ops
  const rwyRaw  = ((document.getElementById('aprt-atis-rwy')  || {}).value || '').toUpperCase().trim();
  const info    = ((document.getElementById('aprt-atis-info') || {}).value || '').toUpperCase().charAt(0);
  const freq    = (document.getElementById('aprt-atis-freq')  || {}).value || '';
  const vhfFreq = ((document.getElementById('aprt-atis-vhf-freq') || {}).value || '').trim();
  const freqs   = [freq, vhfFreq].filter(Boolean).join(' / ');
  const taFt    = settings.transitionAltFt;

  const $rwy  = document.getElementById('aprt-ref-rwy');
  const $info = document.getElementById('aprt-ref-info');
  const $freq = document.getElementById('aprt-ref-freq');
  const $ta   = document.getElementById('aprt-ref-ta');

  if ($rwy)  { $rwy.textContent  = rwyRaw || '—';  $rwy.className  = rwyRaw  ? 'aprt-ref-v' : 'aprt-ref-v dim'; }
  if ($info) { $info.textContent = info || '—'; $info.className = info ? 'aprt-ref-v' : 'aprt-ref-v dim'; }
  if ($freq) { $freq.textContent = freqs ? `${freqs} MHz` : '—'; $freq.className = freqs ? 'aprt-ref-v' : 'aprt-ref-v dim'; }
  if ($ta)   { $ta.textContent   = taFt != null ? `${taFt.toLocaleString()} ft` : '—'; $ta.className = taFt != null ? 'aprt-ref-v' : 'aprt-ref-v dim'; }

  if (_atisLiveRefresh) _atisLiveRefresh();
}

// Shows the theater facts crc-sync sent (app.js's 'theater' case): the
// transition altitude, and the variation at the selected airfield (or the
// theater's centre) with where it came from. No-op before the panel mounts.
export function refreshAprtTheaterFacts() {
  const msg = currentTheaterFacts();
  const $ta  = document.getElementById('aprt-theater-ta');
  const $var = document.getElementById('aprt-theater-var');
  // No theater known: no transition altitude (D10), a dash.
  if ($ta) $ta.textContent = settings.transitionAltFt != null ? `${settings.transitionAltFt.toLocaleString('en-US')} ft` : '—';
  if (!$var) return;
  const apt = _aprtSelectedApt;
  const v = magneticVariationAt(apt ? apt.lat : undefined, apt ? apt.lon : undefined);
  if (v == null) { $var.textContent = '—'; return; }
  const m = (msg && msg.magnetic) || {};
  const where = apt ? (apt.icao || apt.name) : 'centre';
  const note = m.source === 'FIXED' ? 'fixed' : m.source === 'WMM2025+OFFSET' ? 'WMM + offset' : 'WMM';
  $var.textContent = `${Math.abs(v).toFixed(1)}°${v >= 0 ? 'E' : 'W'} (${note}, ${where})`;
  $var.title = m.modelDateValid === false
    ? 'The mission date is outside WMM2025\'s 2025–2030 window, so the model is extrapolated.'
    : 'World Magnetic Model 2025 at the mission date, unless the theater\'s record in the source of truth overrides it.';
}

export function initAprtPanel() {
  const $panel  = document.getElementById('aprt-panel');
  const $search = document.getElementById('aprt-search');
  if (!$panel) return;

  _renderAprtAptList('');

  if ($search) {
    $search.addEventListener('input', () => _renderAprtAptList($search.value));
    $search.addEventListener('click', e => e.stopPropagation());
  }

  // Edit section toggle
  const $editToggle = document.getElementById('aprt-edit-toggle');
  const $editBody   = document.getElementById('aprt-edit-body');
  if ($editToggle && $editBody) {
    $editToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = $editBody.classList.toggle('open');
      $editToggle.classList.toggle('open', open);
    });
  }

  // Manual wx inputs — save locally + refresh ref card on every keystroke
  // for instant feedback; push to crc-sync (src/apt-config.js, squadron-wide)
  // only on 'change' (blur/enter/select-commit), not per keystroke, so
  // typing "3000" into a cloud base doesn't fire 4 WS messages + 4
  // synchronous config-file writes on the server.
  ['aprt-wx-vis',
   'aprt-cld-1-cov', 'aprt-cld-1-base',
   'aprt-cld-2-cov', 'aprt-cld-2-base',
   'aprt-cld-3-cov', 'aprt-cld-3-base',
  ].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => { _saveAprtManualWx(); _updateAprtRefCard(); });
    el.addEventListener('change', _syncAprtManualWx);
  });

  // ATIS inputs that affect the ref card. The two frequencies are the airport's SOT records: a change sends
  // aptAtisFrequencySet (empty clears the record) and is kept nowhere here. rwy/info are persisted per airport and
  // synced squadron-wide (same local-instant / synced-on-change split as the manual wx inputs above).
  // The optional VHF one (crc-sync docs/adr/0158 §5): crc-sync refuses a value outside the VHF band, so only an empty
  // or in-band value is sent; a wrong one stays red here until it is corrected.
  for (const [id, band] of [['aprt-atis-freq', 'UHF'], ['aprt-atis-vhf-freq', 'VHF']]) {
    const $el = document.getElementById(id);
    if (!$el) continue;
    $el.addEventListener('input', () => { _markAtisFreqProblem($el, band); _updateAprtRefCard(); });
    $el.addEventListener('change', () => _sendAtisFrequency($el, band));
  }
  const $infoField = document.getElementById('aprt-atis-info');
  if ($infoField) {
    $infoField.addEventListener('input', _updateAprtRefCard);
    $infoField.addEventListener('change', () => {
      const k = aprtKeyOf(_aprtSelectedApt);
      if (!k) return;
      if (!settings.aprtAtisInfo) settings.aprtAtisInfo = {};
      settings.aprtAtisInfo[k] = $infoField.value;
      saveSettings();
      sendToSync({ type: 'aptConfigSet', key: k, info: $infoField.value });
    });
  }
  const $rwyField = document.getElementById('aprt-atis-rwy');
  if ($rwyField) {
    $rwyField.addEventListener('input', () => { _updateAprtRwyHeading(); _updateAprtRefCard(); });
    $rwyField.addEventListener('change', () => {
      const k = aprtKeyOf(_aprtSelectedApt);
      if (!k) return;
      if (!settings.aprtAtisRwy) settings.aprtAtisRwy = {};
      settings.aprtAtisRwy[k] = $rwyField.value;
      saveSettings();
      sendToSync({ type: 'aptConfigSet', key: k, rwy: $rwyField.value });
    });
  }

  refreshAprtTheaterFacts();

  // ATIS BUILD button
  const $build = document.getElementById('aprt-atis-build');
  if ($build) {
    $build.addEventListener('click', (e) => {
      e.stopPropagation();
      _buildAtisText();
    });
  }

  // ATIS transmit — press to start looping, press again to stop
  let _atisLooping    = false;
  let _atisPauseTimer = null;

  const $tx     = document.getElementById('aprt-atis-tx');
  const $status = document.getElementById('aprt-atis-status');
  // Cached node references, not re-queried per tick — same reasoning as
  // $tx/$status above. dockview detaches the airport panel's DOM subtree
  // from `document` when the panel is closed (checkbox, pin, its own tab's
  // "x"), so a live `document.getElementById('aprt-atis-text')` inside the
  // 5s _doAtisTransmit loop below started returning null the moment the
  // panel closed — `.value` on that null then threw, silently killing the
  // loop (uncaught inside a setTimeout callback) and the ATIS with it. The
  // cached element reference stays valid — and still reflects its current
  // .value — even while detached, so the loop (and a real ATIS on a real
  // frequency shouldn't care whether anyone has the panel open) keeps
  // running regardless of the panel's open/closed state.
  const $text   = document.getElementById('aprt-atis-text');
  // The airport the loop runs at: STOP releases its ATIS there, even if another airport was selected since. The
  // frequencies are the airport's records, which crc-sync reads at every tick (atis-transmit.js).
  let _atisLoopIcao = null;
  const _atisIcao = () => _atisLoopIcao || aprtKeyOf(_aprtSelectedApt);

  // Live cross-client indicator: `atisActive` (app.js) is the "who's
  // transmitting on which frequency" list crc-sync broadcasts on every
  // /api/atis-transmit start/stop and on a periodic tick (see AtisStore's
  // presence tracking) — this is what turns "another controller is running
  // ATIS on this frequency" from something you only discover by pressing
  // TRANSMIT yourself and getting a 409 into something visible passively.
  // Deliberately doesn't touch $tx.disabled — the 409 path remains the
  // actual enforcement; this is a status hint, not a lock.
  function _refreshAtisLiveStatus() {
    if (_atisLooping || !$status) return; // our own loop's status already reflects reality
    // Either frequency (UHF or VHF) held by another controller's ATIS.
    const inUseHz = atisInUseElsewhere(atisActive, atisRecordHz(_atisIcao()), _atisOwnerId);
    if (inUseHz != null) {
      $status.textContent = atisInUseText(inUseHz);
      $status.className   = 'aprt-atis-status err';
    } else if ($status.textContent.startsWith('IN USE')) {
      $status.textContent = 'STOPPED';
      $status.className   = 'aprt-atis-status';
    }
  }
  _atisLiveRefresh = _refreshAtisLiveStatus;
  _refreshAtisLiveStatus();

  function _stopAtisLoop() {
    _atisLooping = false;
    clearTimeout(_atisPauseTimer);
    if ($tx) { $tx.textContent = 'TRANSMIT'; $tx.classList.remove('aprt-btn-active'); $tx.disabled = false; }
    if ($status) { $status.textContent = 'STOPPED'; $status.className = 'aprt-atis-status'; }

    // Best-effort: tell crc-sync to cancel/release this frequency so a
    // still-in-flight transmit doesn't keep playing and the frequency frees
    // up for another client immediately, instead of waiting out the TTL.
    // Both frequencies: crc-sync cancels each in-flight call.
    const icao = _atisIcao();
    _atisLoopIcao = null;
    _postAtisStop(icao);
  }

  function _doAtisTransmit() {
    if (!_atisLooping) return;

    const icao = _atisLoopIcao;
    const text = (($text || {}).value || '').trim();
    if (!icao || !text) { _stopAtisLoop(); return; }
    // The airport's UHF and, when set, VHF record; crc-sync transmits on both at once and answers when both have played,
    // and releases a frequency a changed record no longer uses.

    const pos  = _aprtSelectedApt
      ? { lat: _aprtSelectedApt.lat, lon: _aprtSelectedApt.lon, alt: _aprtSelectedApt.elev || 0 }
      : { lat: 0, lon: 0, alt: 0 };
    const coal = getUserCoalition();

    if ($status) { $status.textContent = 'TRANSMITTING…'; $status.className = 'aprt-atis-status'; }

    fetch('/api/atis-transmit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ..._syncAuthHeaders() },
      body: JSON.stringify({
        ssml: text, icao, coalition: coal, position: pos,
        ownerId: _atisOwnerId,
      }),
    })
      .then(r => r.json().then(d => ({ status: r.status, d })))
      .then(({ status, d }) => {
        if (!_atisLooping) return;
        if (status === 409) {
          // Refused whole: crc-sync started neither frequency and says which one another client holds.
          _atisLooping = false;
          _atisLoopIcao = null;
          clearTimeout(_atisPauseTimer);
          if ($tx) { $tx.textContent = 'TRANSMIT'; $tx.classList.remove('aprt-btn-active'); $tx.disabled = false; }
          if ($status) { $status.textContent = d.frequency ? atisInUseText(d.frequency) : 'IN USE (another client)'; $status.className = 'aprt-atis-status err'; }
          return;
        }
        if (!d.ok) { _stopAtisLoop(); if ($status) { $status.textContent = d.error || 'Error'; $status.className = 'aprt-atis-status err'; } return; }
        if ($status) { $status.textContent = 'WAITING…'; $status.className = 'aprt-atis-status'; }
        _atisPauseTimer = setTimeout(_doAtisTransmit, 5000);
      })
      .catch(() => {
        if (_atisLooping) { _stopAtisLoop(); if ($status) { $status.textContent = 'UNAVAILABLE'; $status.className = 'aprt-atis-status err'; } }
      });
  }

  if ($tx) {
    $tx.addEventListener('click', (e) => {
      e.stopPropagation();
      if (_atisLooping) { _stopAtisLoop(); return; }

      const icao = aprtKeyOf(_aprtSelectedApt);
      const text = (($text || {}).value || '').trim();
      if (atisRecordOf(icao).uhf == null || !text) {
        if ($status) { $status.textContent = 'Freq and text required.'; $status.className = 'aprt-atis-status err'; }
        return;
      }

      _atisLoopIcao = icao;
      _atisLooping = true;
      $tx.textContent = 'STOP';
      $tx.classList.add('aprt-btn-active');
      _doAtisTransmit();
    });
  }
}

function _renderAprtAptList(filter) {
  const $list = document.getElementById('aprt-apt-list');
  if (!$list) return;

  const term     = (filter || '').trim().toLowerCase();
  const airports = (missionData && missionData.airports) || [];
  const filtered = airports
    .filter(a => a.lat && a.lon && a.name !== 'H' && !/helipad|farp|fob/i.test(a.name))
    .sort((a, b) => (a.icao || a.name).localeCompare(b.icao || b.name))
    .filter(a => !term ||
      (a.icao || '').toLowerCase().includes(term) ||
      (a.name || '').toLowerCase().includes(term));

  $list.innerHTML = '';

  if (filtered.length === 0) {
    $list.innerHTML = '<div style="font-size:10px;color:var(--ui-text-dim);font-style:italic;padding:4px 14px">' +
      (term ? 'No match.' : 'No airports.') + '</div>';
    return;
  }

  for (const a of filtered) {
    const row      = document.createElement('div');
    const isActive = _aprtSelectedApt && _aprtSelectedApt.name === a.name;
    row.className  = 'aprt-apt-row' + (isActive ? ' active' : '');
    const code = document.createElement('span');
    code.textContent = a.icao || a.name;
    const sub = document.createElement('span');
    sub.className = 'aprt-apt-sub';
    sub.textContent = a.icao ? a.name : '';
    row.append(code, sub);
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      _setAprtSelectedApt(a);
      _renderAprtAptList(document.getElementById('aprt-search').value || '');
      // Restore this airport's squadron-wide ATIS setup: its frequency records
      // (the SOT's, aprt-atis-freqs.js) and its rwy/info (crc-sync's
      // apt-config.js; settings.aprtAtis* here is just this client's cache of
      // the server-authoritative value).
      const key = aprtKeyOf(a) || ''; // no ICAO yet: nothing saved is shown, and the inputs are read-only
      applyAprtEditable(a);
      _showAtisRecords(key);
      const $rwy = document.getElementById('aprt-atis-rwy');
      if ($rwy) $rwy.value = (settings.aprtAtisRwy || {})[key] || '';
      const $info = document.getElementById('aprt-atis-info');
      if ($info) $info.value = (settings.aprtAtisInfo || {})[key] || '';
      _updateAprtRwyHeading();
      refreshAprtTheaterFacts();
      _fetchAndShowAprtWeather(a);
    });
    $list.appendChild(row);
  }
}

let _aprtLastFetchedWx = null; // cache of last successful weather fetch

function _fetchAndShowAprtWeather(apt) {
  _aprtLastFetchedWx = null;
  _loadAprtManualWx(apt);
  _updateAprtRefCard();

  fetch(`/api/apt-weather?lat=${apt.lat}&lon=${apt.lon}&alt=${apt.elev || 0}`, { headers: _syncAuthHeaders() })
    .then(r => r.json())
    .then(d => {
      if (!d.error) {
        _aprtLastFetchedWx = d;
        _updateAprtRefCard();
      }
    })
    .catch(() => {});
}

function _buildAtisText() {
  // ── TTS helpers ─────────────────────────────────────────────────────────
  const NATO = {
    A:'Alpha', B:'Bravo',   C:'Charlie', D:'Delta',   E:'Echo',    F:'Foxtrot',
    G:'Golf',  H:'Hotel',   I:'India',   J:'Juliet',  K:'Kilo',    L:'Lima',
    M:'Mike',  N:'November',O:'Oscar',   P:'Papa',    Q:'Quebec',  R:'Romeo',
    S:'Sierra',T:'Tango',   U:'Uniform', V:'Victor',  W:'Whiskey', X:'X-ray',
    Y:'Yankee',Z:'Zulu',
  };
  const CLOUD_WORDS = { SKC:'sky clear', FEW:'few', SCT:'scattered', BKN:'broken', OVC:'overcast' };
  const RWY_SUFFIX  = { L:'Left', R:'Right', C:'Center' };

  // Space every digit individually; replace decimal point with "decimal"
  const spellDigits = s =>
    String(s).replace(/\./g, '§').split('')
      .map(c => c === '§' ? 'decimal' : c)
      .join(' ').replace(/\s+/g, ' ').trim();

  // Handle negative numbers: "-5" → "minus 5"
  const spellNum = s => {
    const str = String(s);
    return str.startsWith('-') ? 'minus ' + spellDigits(str.slice(1)) : spellDigits(str);
  };

  // Runway: "28R" → "2 8 Right", "05" → "0 5"
  const spellRwy = s => {
    const m = String(s).toUpperCase().match(/^(\d{1,2})([LRC]?)$/);
    if (!m) return s;
    return spellDigits(m[1].padStart(2,'0')) + (RWY_SUFFIX[m[2]] ? ' ' + RWY_SUFFIX[m[2]] : '');
  };

  // ── Data ─────────────────────────────────────────────────────────────────
  const apt      = _aprtSelectedApt;
  const wx       = _aprtLastFetchedWx;
  const key      = aprtKeyOf(apt);
  const manualWx = (key && settings.aprtManualWx && settings.aprtManualWx[key]) || {};

  const infoLetter = ((document.getElementById('aprt-atis-info')    || {}).value || 'A').toUpperCase().charAt(0);
  const rwyRaw     = ((document.getElementById('aprt-atis-rwy')     || {}).value || '').toUpperCase().trim();
  const comment    = ((document.getElementById('aprt-atis-comment') || {}).value || '').trim();
  const taFt       = settings.transitionAltFt;

  const aptName  = apt ? (apt.name || apt.icao) : 'THIS STATION';
  // ATIS wind is magnetic (decisions H76), converted by crc-sync. Unknown
  // variation: the ATIS says the wind is not available rather than read a
  // true value as magnetic.
  const windDir  = wx && wx.windFromMagnetic != null ? String(wx.windFromMagnetic).padStart(3, '0') : (wx ? null : '000');
  const windKt   = wx ? wx.windKt   : 0;
  const tempC    = wx ? wx.tempC    : 0;
  const qnhHpa   = wx ? wx.pressureHpa : 1013;
  const qnhInhg  = (qnhHpa / 33.8639).toFixed(2);
  const visRaw   = manualWx.vis !== '' && manualWx.vis != null ? String(manualWx.vis) : '10';
  const vis      = spellDigits(visRaw) + ' kilometers';
  const taK      = taFt != null ? Math.round(taFt / 1000) : null;

  // ── TTS-ready values ──────────────────────────────────────────────────────
  const infoPhon    = NATO[infoLetter] || infoLetter;
  const rwySpelled  = rwyRaw  ? spellRwy(rwyRaw)            : '—';
  const taSpelled   = taK != null ? spellDigits(taK) + ' thousand' : null;
  const windDirSp   = windDir == null ? null : spellDigits(windDir);
  const windKtSp    = spellNum(windKt);
  const tempSp      = spellNum(tempC);
  const qnhHpaSp    = spellDigits(qnhHpa);
  const qnhInhgSp   = spellDigits(qnhInhg);

  // Cloud layers
  const cloudLayers = (manualWx.clouds || []).filter(c => c.cover && c.base);
  const hasClouds   = cloudLayers.some(c => c.cover !== 'SKC');

  const cloudLines = hasClouds
    ? cloudLayers
        .filter(c => c.cover && c.cover !== 'SKC' && c.base)
        .map(c => {
          const word    = CLOUD_WORDS[c.cover] || c.cover.toLowerCase();
          const baseStr = Math.round(Number(c.base) / 100).toString().padStart(3, '0');
          return `Cloud base ${word} at ${spellDigits(baseStr)}.`;
        })
    : ['Sky clear.'];

  const lines = [
    `This is ${aptName} ATIS information ${infoPhon}.`,
    `Expect runway ${rwySpelled}.`,
    // No transition altitude known (no theater, D10): the ATIS says none rather than a guess.
    ...(taSpelled != null ? [`Transition altitude ${taSpelled}.`] : []),
    windDirSp == null ? 'Wind not available.' : `Wind ${windDirSp} degrees, ${windKtSp} knots.`,
    `Visibility ${vis}.`,
    ...cloudLines,
    `Temperature ${tempSp} degrees.`,
    `Q N H ${qnhHpaSp} hectopascal or ${qnhInhgSp} inches.`,
    ...(comment ? [comment] : []),
    `Advise on initial contact you have information ${infoPhon}.`,
  ];

  const $text = document.getElementById('aprt-atis-text');
  if ($text) $text.value = lines.join('\n');
}

function _manualWxFromDom() {
  return {
    vis: (document.getElementById('aprt-wx-vis') || {}).value || '',
    clouds: [1, 2, 3].map(i => ({
      cover: (document.getElementById(`aprt-cld-${i}-cov`) || {}).value || '',
      base:  (document.getElementById(`aprt-cld-${i}-base`) || {}).value || '',
    })),
  };
}

function _saveAprtManualWx() {
  const key = aprtKeyOf(_aprtSelectedApt);
  if (!key) return;
  if (!settings.aprtManualWx) settings.aprtManualWx = {};
  settings.aprtManualWx[key] = _manualWxFromDom();
  saveSettings();
}

// Pushes the currently-selected airport's manual wx to crc-sync (squadron-
// wide, src/apt-config.js) — called on 'change' (see initAprtPanel), not
// per-keystroke like _saveAprtManualWx above.
function _syncAprtManualWx() {
  const key = aprtKeyOf(_aprtSelectedApt);
  if (!key) return;
  sendToSync({ type: 'aptConfigSet', key, manualWx: _manualWxFromDom() });
}

function _loadAprtManualWx(apt) {
  const key = aprtKeyOf(apt);
  const wx  = (key && (settings.aprtManualWx || {})[key]) || {};
  const $vis = document.getElementById('aprt-wx-vis');
  if ($vis) $vis.value = wx.vis || '';
  (wx.clouds || []).forEach((c, i) => {
    const $cov  = document.getElementById(`aprt-cld-${i + 1}-cov`);
    const $base = document.getElementById(`aprt-cld-${i + 1}-base`);
    if ($cov)  $cov.value  = c.cover || '';
    if ($base) $base.value = c.base  || '';
  });
  // Clear layers not in saved data
  for (let i = (wx.clouds || []).length + 1; i <= 3; i++) {
    const $cov  = document.getElementById(`aprt-cld-${i}-cov`);
    const $base = document.getElementById(`aprt-cld-${i}-base`);
    if ($cov)  $cov.value  = '';
    if ($base) $base.value = '';
  }
}

// Re-syncs the freq/runway/info/manual-wx inputs for whichever airport is
// currently selected — called from app.js when an 'apt-config' broadcast
// arrives from crc-sync (any client, including this one, having edited it),
// so a second controller looking at the same airport sees the update live
// instead of only the next time they reselect it. Skips whichever field (if
// any) the user currently has focused, so a live edit from someone else
// can't overwrite this controller's own in-progress keystrokes.
export function refreshAprtSelectedApt() {
  if (!_aprtSelectedApt) return;
  // No ICAO yet: no key, so the empty object below and every field blank and read-only (aprt-airport.js).
  const key    = aprtKeyOf(_aprtSelectedApt) || '';
  const active = document.activeElement;
  applyAprtEditable(_aprtSelectedApt);

  const $rwy  = document.getElementById('aprt-atis-rwy');
  const $info = document.getElementById('aprt-atis-info');
  _showAtisRecords(key, active);
  if ($rwy  && active !== $rwy)  $rwy.value  = (settings.aprtAtisRwy  || {})[key] || '';
  if ($info && active !== $info) $info.value = (settings.aprtAtisInfo || {})[key] || '';

  const wx = (settings.aprtManualWx || {})[key] || {};
  const $vis = document.getElementById('aprt-wx-vis');
  if ($vis && active !== $vis) $vis.value = wx.vis || '';
  for (let i = 1; i <= 3; i++) {
    const c     = (wx.clouds || [])[i - 1] || {};
    const $cov  = document.getElementById(`aprt-cld-${i}-cov`);
    const $base = document.getElementById(`aprt-cld-${i}-base`);
    if ($cov  && active !== $cov)  $cov.value  = c.cover || '';
    if ($base && active !== $base) $base.value = c.base  || '';
  }

  _updateAprtRwyHeading();
  _updateAprtRefCard();
}

// Called on every mission data (app.js's 'init'). The selected airports are looked up again by name first, so an
// ICAO that a later message fills in is picked up (aprt-airport.js); the list is redrawn only while the panel is open.
export function refreshAprtAptList() {
  if (reselectAirports((missionData && missionData.airports) || []) && typeof document !== 'undefined') refreshAprtSelectedApt();
  if (typeof document === 'undefined') return;
  const $panel = document.getElementById('aprt-panel');
  if (!$panel || !$panel.classList.contains('open')) return;
  _renderAprtAptList(document.getElementById('aprt-search').value || '');
}

// A runway-status record arriving (or changing) after the runway was typed: the centreline moves onto the end's true heading
// (crc-sync docs/adr/0139). Only when it changes what is drawn.
onEfspChanged(['bays', 'snapshot'], () => {
  const raw = ((typeof document !== 'undefined' && document.getElementById('aprt-atis-rwy')) || {}).value || '';
  const t = facilityRunwayTrueDeg(_aprtSelectedApt, raw, getAllEfspRunwayStatuses());
  if (t != null && t !== _aprtRwyTrueDeg) _updateAprtRwyHeading();
});
