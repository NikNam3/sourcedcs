'use strict';
import { clearTrackRename, kinematics, setTrackRename, verticalFpm } from '../geo.js';
import { getLatestTrack } from '../picture.js';
import { magneticText } from '../magnetic.js';
import { clearIffOverride, getIff, iffColor, setIffOverride } from '../iff.js';
import { altitudeLong, tagEditable, trackName, typeText } from '../track-label.js';
import { dock, ensureTrackPanel } from '../dock-handle.js';
import { alertRestoreTargets, alertSuppressTargets, restoreAlert, suppressAlert } from './efsp/alert-suppress.js';
import { alertsForTrack, isAlertSuppressed } from './efsp/efsp-state.js';
import { laInhibitAction, runwayInhibitAction, toggleLaInhibit, toggleRunwayInhibit } from './alert-inhibits.js';
import { getActingPositions } from './efsp/efsp-ws.js';
import { history, tracks } from '../picture.js';
import { settings } from '../settings.js';
import { everyDocument, isActiveElement } from '../windows.js';
import { markEfspChanged, onEfspChanged } from './efsp/efsp-change-bus.js';

// ── Track info panel ─────────────────────────────────────────────────────
// Left-clicking an aircraft track opens this persistent side panel. It
// shows what this controller's sensors know about the contact (crc-sync's
// docs/adr/0059 — every string from track-label.js), its conflict alerts,
// and the IFF and tag controls. Also owns the ground-vehicle tag popup (a small, unrelated floating
// input shown when left-clicking a ground vehicle icon) — grouped here
// because both are "click a map icon, get a small info/edit surface"
// interactions triggered from the same map click-handling code.
// Split out of the former ui.js "god file" (history).

let _trackPanelId = null; // currently displayed track id (string), or null

export function initTrackPanel() {
  const $panel   = everyDocument.getElementById('track-panel');
  if (!$panel) return;

  // IFF buttons
  const iffColors = () => ({
    friendly: settings.colFriendly || '#4488cc',
    bogey:    settings.colBogey    || '#ccaa00',
    neutral:  settings.colNeutral  || '#888888',
    bandit:   settings.colBandit   || '#cc6600',
    hostile:  settings.colHostile  || '#cc2222',
  });

  $panel.querySelectorAll('.tp-iff-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (_trackPanelId == null) return;
      setIffOverride(_trackPanelId, btn.dataset.state);
      _refreshIffButtons();
      markEfspChanged('map');
    });
  });

  everyDocument.getElementById('tp-iff-clr').addEventListener('click', (e) => {
    e.stopPropagation();
    if (_trackPanelId == null) return;
    clearIffOverride(_trackPanelId);
    _refreshIffButtons();
    markEfspChanged('map');
  });

  // Tag controls: a name for a contact nothing else identifies. Disabled
  // while the contact's flight (or its datalink report) names it.
  const $renameInput = everyDocument.getElementById('tp-rename-input');
  const commitRename = () => {
    if (_trackPanelId == null) return;
    setTrackRename(_trackPanelId, $renameInput.value);
    markEfspChanged('map');
    _refreshCallsign();
  };
  everyDocument.getElementById('tp-rename-set').addEventListener('click', (e) => {
    e.stopPropagation(); commitRename();
  });
  everyDocument.getElementById('tp-rename-clr').addEventListener('click', (e) => {
    e.stopPropagation();
    if (_trackPanelId == null) return;
    clearTrackRename(_trackPanelId);
    $renameInput.value = '';
    markEfspChanged('map');
    _refreshCallsign();
  });
  $renameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
    if (e.key === 'Escape') { closeTrackPanel(); }
  });
  $renameInput.addEventListener('click', e => e.stopPropagation());

  function _refreshIffButtons() {
    const cols = iffColors();
    // Fresh (non-sweep-gated) lookup: an IFF declaration is crc-sync's
    // shared state, not a radar return, so it should reflect immediately —
    // not wait for the simulated radar beam to next illuminate this track.
    const t        = _trackPanelId != null ? getLatestTrack(_trackPanelId) : null;
    const override = t ? t.iffOverride : null;
    $panel.querySelectorAll('.tp-iff-btn').forEach(btn => {
      const col = cols[btn.dataset.state] || '#888888';
      btn.style.color       = col;
      btn.style.borderColor = col + '55';
      btn.classList.toggle('iff-active', btn.dataset.state === override);
    });
    if (t) _refreshIffState(t);
  }

  function _refreshCallsign() {
    if (_trackPanelId == null) return;
    const t = getLatestTrack(_trackPanelId);
    if (t) everyDocument.getElementById('tp-callsign').textContent = trackName(t);
  }

  // Expose so updateTrackPanel can call them
  initTrackPanel._refreshIffButtons = _refreshIffButtons;

  return { onClose: closeTrackPanel };
}

function _refreshIffState(t) {
  const state  = getIff(t);
  const col    = iffColor(state);
  const $badge = everyDocument.getElementById('tp-iff-state');
  if (!$badge) return;
  $badge.innerHTML = '';
  const span = document.createElement('span');
  span.className   = 'tp-iff-state';
  span.textContent = state.toUpperCase();
  span.style.color       = col;
  span.style.borderColor = col + '55';
  $badge.appendChild(span);
}

export function showTrackPanel(id) {
  _trackPanelId = String(id);
  // Track Info is a closable panel: clicking a track is its reopen path, so get-or-create it.
  if (dock) ensureTrackPanel().api.setActive();
  updateTrackPanel();
}

// Clears the currently-displayed track's data. Track Info now lives as a
// permanent tab in the left dockview group rather than a panel that can be
// hidden outright, so "closing" it just blanks its content — it no longer
// forces the view away to whatever tab the user had open before (dockview
// owns tab switching, and yanking focus away on every empty-map click would
// be more surprising than useful).
export function closeTrackPanel() {
  _trackPanelId    = null;
}

// The words for each alert kind (a display map: which alert stands is crc-sync's).
const ALERT_NAME = { CA: 'Conflict Alert', MCI: 'Mode C Intruder', LA: 'Low Altitude', ARV: 'Wrong runway', RUNWAY: 'Runway', ATPA: 'ATPA' };

/**
 * The alerts on this contact, any kind (crc-sync's efsp-alerts), each with the command this controller has on it:
 * SUPPRESS (JO 7110.65BB 5-14-6 c.1, no acknowledge needed first), RESTORE where it is suppressed, or none where it is
 * not shown at a Position they act at. Nothing is listed while nothing is wrong.
 * @returns {{ alert: object, text: string, off: boolean, action: 'SUPPRESS'|'RESTORE'|null }[]}
 */
export function trackAlertLines(trackId, alerts = alertsForTrack(trackId), acting = getActingPositions()) {
  const id = String(trackId);
  const clock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  return alerts.map((a) => {
    const off = isAlertSuppressed(a);
    const name = ALERT_NAME[a.kind] || a.kind;
    const other = a.a === id ? a.bCallsign : a.b === id ? a.aCallsign : null;
    const text = (a.kind === 'CA' || a.kind === 'MCI') && other
      ? `${name} with ${other} in ${clock(a.timeToCpaSec)}. Closest ${a.minNm} NM / ${a.vertFt} ft.`
      : name;
    const action = alertSuppressTargets(a, acting).length ? 'SUPPRESS' : alertRestoreTargets(a, acting).length ? 'RESTORE' : null;
    return { alert: a, text: off ? `${text} Suppressed.` : text, off, action };
  });
}

function _refreshTrackAlerts(trackId) {
  const $alerts = everyDocument.getElementById('tp-alerts');
  if (!$alerts) return;
  $alerts.innerHTML = '';
  for (const l of trackAlertLines(trackId)) {
    const div = document.createElement('div');
    div.className = 'tp-alert' + (l.off ? ' tp-alert-off' : '');
    div.textContent = l.text;
    div.dataset.alertId = l.alert.id;
    if (l.action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tp-alert-suppress';
      btn.textContent = l.action;
      btn.title = l.action === 'SUPPRESS' ? 'Suppress this alert at your Positions' : 'Show this alert again';
      btn.addEventListener('click', () => { if (l.action === 'SUPPRESS') suppressAlert(l.alert); else restoreAlert(l.alert); });
      div.appendChild(btn);
    }
    $alerts.appendChild(div);
  }
  const keys = [
    [runwayInhibitAction(trackId), 'tp-runway-inhibit', () => toggleRunwayInhibit(trackId), 'Out of the runway safety logic', 'Back in the runway safety logic'],
    [laInhibitAction(trackId), 'tp-la-inhibit', () => toggleLaInhibit(trackId), 'No low-altitude alert for this track', 'Low-altitude alerts again'],
  ];
  for (const [a, cls, onClick, offTip, onTip] of keys) {
    if (!a) continue;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = `tp-alert-suppress ${cls}`; btn.textContent = a.label; btn.title = a.on ? offTip : onTip;
    btn.addEventListener('click', onClick);
    $alerts.appendChild(btn);
  }
}

export function updateTrackPanel() {
  if (_trackPanelId == null) return;
  const t = tracks.get(_trackPanelId);
  if (!t) return; // track faded out — leave panel open with last values

  // Who the contact is (its name, IFF, tag) reflects immediately, independent
  // of the sweep-gated `t` used for position and altitude below — see
  // getLatestTrack's definition in picture.js.
  const fresh = getLatestTrack(_trackPanelId) || t;

  const hist     = history.get(_trackPanelId) || [];
  const { heading, speedKt } = kinematics(hist);
  const fpm      = verticalFpm(hist);

  // Header
  everyDocument.getElementById('tp-callsign').textContent = trackName(fresh);
  everyDocument.getElementById('tp-type').textContent     = typeText(fresh);

  // Properties — only what a sensor gives; '—' for the rest.
  everyDocument.getElementById('tp-alt').textContent = altitudeLong(t);
  everyDocument.getElementById('tp-vs').textContent  = fpm == null ? '—'
    : Math.abs(fpm) < 50 ? 'level' : `${fpm > 0 ? '+' : ''}${Math.round(fpm)} fpm`;
  // kinematics() gives a TRUE course over the ground (from lat/lon deltas);
  // shown magnetic, like every heading (magnetic.js, crc-sync docs/adr/0085).
  everyDocument.getElementById('tp-hdg').textContent  =
    `${magneticText(heading, t.lat, t.lon)}°`;
  everyDocument.getElementById('tp-spd').textContent  =
    `${Math.round(speedKt)} kt`;
  everyDocument.getElementById('tp-sqwk').textContent = (t.ssr && t.ssr.code) || '—';

  // IFF state badge
  _refreshIffState(fresh);

  // Assigned values and alerts (docs/adr/0058)
  _refreshTrackAlerts(String(_trackPanelId));

  // IFF buttons
  if (initTrackPanel._refreshIffButtons) initTrackPanel._refreshIffButtons();

  // Tag input (only pre-fill if it's not focused); disabled while the
  // contact's flight or datalink report names it.
  const $ri = everyDocument.getElementById('tp-rename-input');
  if ($ri) {
    const editable = tagEditable(fresh);
    $ri.disabled = !editable;
    $ri.placeholder = editable ? 'tag…' : `named by its ${fresh.label.source === 'DATALINK' ? 'datalink report' : 'flight'}`;
    if (!isActiveElement($ri)) $ri.value = (fresh.label && fresh.label.tag) || '';
  }
}

onEfspChanged(['alerts', 'scope', 'positions'], () => updateTrackPanel()); // a conflict alert on the open contact (efsp-change-bus.js)
