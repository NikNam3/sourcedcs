'use strict';
import { clearTrackRename, kinematics, setTrackRename, verticalFpm } from '../geo.js';
import { getLatestTrack } from '../picture.js';
import { magneticText } from '../magnetic.js';
import { clearIffOverride, getIff, iffColor, setIffOverride } from '../iff.js';
import { altitudeLong, tagEditable, trackName, typeText } from '../track-label.js';
import { dock, ensureTrackPanel } from '../dock-handle.js';
import { conflictRestoreTargets, conflictSuppressTargets, restoreConflict, suppressConflict } from './efsp/conflict-suppress.js';
import { conflictAlertsForTrack, conflictName } from './efsp/efsp-state.js';
import { history, tracks } from '../picture.js';
import { settings } from '../settings.js';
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
  const $panel   = document.getElementById('track-panel');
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

  document.getElementById('tp-iff-clr').addEventListener('click', (e) => {
    e.stopPropagation();
    if (_trackPanelId == null) return;
    clearIffOverride(_trackPanelId);
    _refreshIffButtons();
    markEfspChanged('map');
  });

  // Tag controls: a name for a contact nothing else identifies. Disabled
  // while the contact's flight (or its datalink report) names it.
  const $renameInput = document.getElementById('tp-rename-input');
  const commitRename = () => {
    if (_trackPanelId == null) return;
    setTrackRename(_trackPanelId, $renameInput.value);
    markEfspChanged('map');
    _refreshCallsign();
  };
  document.getElementById('tp-rename-set').addEventListener('click', (e) => {
    e.stopPropagation(); commitRename();
  });
  document.getElementById('tp-rename-clr').addEventListener('click', (e) => {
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
    if (t) document.getElementById('tp-callsign').textContent = trackName(t);
  }

  // Expose so updateTrackPanel can call them
  initTrackPanel._refreshIffButtons = _refreshIffButtons;

  return { onClose: closeTrackPanel };
}

function _refreshIffState(t) {
  const state  = getIff(t);
  const col    = iffColor(state);
  const $badge = document.getElementById('tp-iff-state');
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
  // Track Info is a normal closable panel now (see dock.js's REQUIRED_PANELS
  // comment) — clicking a track is its reopen path, so get-or-create it
  // rather than assuming it's already there.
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

/**
 * The conflict alerts on this contact (crc-sync docs/adr/0118, 0145), each with SUPPRESS or RESTORE. Nothing is shown
 * while nothing is wrong. The assigned values, the conformance and the airspace-entry lines read the correlated Strip
 * and went with the old Board (state model stage 2, Task 17).
 */
function _refreshTrackAlerts(trackId) {
  const $alerts = document.getElementById('tp-alerts');
  if (!$alerts) return;
  const lines = [];
  const clock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  for (const c of conflictAlertsForTrack(trackId)) {
    // crc-sync's docs/adr/0145: SUPPRESS on the alert itself, one click; a suppressed one stays, grey, with RESTORE.
    lines.push({ bad: !c.suppressed, off: c.suppressed, conflict: c, text: `${conflictName(c)} with ${c.otherCallsign} in ${clock(c.timeToCpaSec)}. Closest ${c.minNm} NM / ${c.vertFt} ft.${c.suppressed ? ' Suppressed.' : ''}` });
  }
  $alerts.innerHTML = '';
  for (const l of lines) {
    const div = document.createElement('div');
    div.className = 'tp-alert' + (l.off ? ' tp-alert-off' : l.bad ? '' : ' tp-alert-attn');
    div.textContent = l.text;
    if (l.conflict) {
      div.dataset.conflictId = l.conflict.id;
      const c = l.conflict;
      const suppress = conflictSuppressTargets(c).length > 0;
      const restore = !suppress && conflictRestoreTargets(c).length > 0;
      if (suppress || restore) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tp-alert-suppress';
        btn.textContent = suppress ? 'SUPPRESS' : 'RESTORE';
        btn.title = suppress ? `Stop this ${conflictName(c)} flashing at your Position, for this pair only` : `Show this ${conflictName(c)} in full again`;
        btn.addEventListener('click', () => { if (suppress) suppressConflict(c); else restoreConflict(c); });
        div.appendChild(btn);
      }
    }
    $alerts.appendChild(div);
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
  document.getElementById('tp-callsign').textContent = trackName(fresh);
  document.getElementById('tp-type').textContent     = typeText(fresh);

  // Properties — only what a sensor gives; '—' for the rest.
  document.getElementById('tp-alt').textContent = altitudeLong(t);
  document.getElementById('tp-vs').textContent  = fpm == null ? '—'
    : Math.abs(fpm) < 50 ? 'level' : `${fpm > 0 ? '+' : ''}${Math.round(fpm)} fpm`;
  // kinematics() gives a TRUE course over the ground (from lat/lon deltas);
  // shown magnetic, like every heading (magnetic.js, crc-sync docs/adr/0085).
  document.getElementById('tp-hdg').textContent  =
    `${magneticText(heading, t.lat, t.lon)}°`;
  document.getElementById('tp-spd').textContent  =
    `${Math.round(speedKt)} kt`;
  document.getElementById('tp-sqwk').textContent = (t.ssr && t.ssr.code) || '—';

  // IFF state badge
  _refreshIffState(fresh);

  // Assigned values and alerts (docs/adr/0058)
  _refreshTrackAlerts(String(_trackPanelId));

  // IFF buttons
  if (initTrackPanel._refreshIffButtons) initTrackPanel._refreshIffButtons();

  // Tag input (only pre-fill if it's not focused); disabled while the
  // contact's flight or datalink report names it.
  const $ri = document.getElementById('tp-rename-input');
  if ($ri) {
    const editable = tagEditable(fresh);
    $ri.disabled = !editable;
    $ri.placeholder = editable ? 'tag…' : `named by its ${fresh.label.source === 'DATALINK' ? 'datalink report' : 'flight'}`;
    if (document.activeElement !== $ri) $ri.value = (fresh.label && fresh.label.tag) || '';
  }
}

onEfspChanged(['alerts', 'scope', 'positions'], () => updateTrackPanel()); // a conflict alert on the open contact (efsp-change-bus.js)
