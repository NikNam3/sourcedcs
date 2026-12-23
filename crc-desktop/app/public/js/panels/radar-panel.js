'use strict';
import { NM_M } from '../geo.js';
import { PANEL_TITLES, addMap, closeMap, isDockPanelOpen, isPanelPinned, openMaps, setPanelPinned, toggleDockPanel } from '../dock-handle.js';
import { mapLabel } from '../maps/saved-maps.js';
import { hideLosProfile, showLosProfile } from './los-panel.js';
import { coverageSignedOnPositions, getActiveRadars } from '../picture.js';

// ── Coverage panel: the radars this controller is looking through ─────────
//
// This used to be a radar SELECTOR — a search box, a checkbox per radar, and
// an `enabledRadarIds` set in localStorage that decided what this client could
// see. It is now a read-only list, because coverage follows the Positions a
// controller holds rather than what they tick (crc-sync's docs/adr/0042).
//
// That is the inverse of the arrow crc-sync's docs/adr/0033 rejected. 0033
// refused to derive Positions FROM radar selection, partly because Ground and
// Clearance Delivery have no radar at all, and partly because "coupling
// authority to visibility means a controller silently acquires or loses the
// right to act on Strips by adjusting their display". Running it the other way
// — declare what you hold, receive what it can see — removes that hazard
// instead of reintroducing it. The one place a Position is taken is the sign-on
// map (sign-on/).
//
// The DATALINK toggle went with the selector. What it did — auto-include every
// own-coalition airborne radar — is now a property of the Positions it belongs
// to: TAC_C2, AIC and GCI carry `coalition: 'own'` selectors in crc-sync's
// facility config. It was never really a display preference; it was a
// description of what a Military Radar Unit works from.
//
// Split out of the former ui.js "god file" (history).

const TYPE_LABELS = { airport: 'AIRPORT', approach: 'APPROACH', awacs: 'AWACS', fighter: 'FIGHTER', carrier: 'CARRIER', surface: 'SURFACE' };

// Called from app.js when a `coverage` message lands, or when the mission data
// behind the radar list changes. There is nothing to preserve across a
// re-render any more — no search term, no partial selection — so this just
// redraws.
export function refreshRadarPanelData() {
  renderCoverageList();
}

// ── The radar list: collapsed by default (H171 FT-Q11) ──────────────────
//
// A CTR controller sees a couple of hundred radars; the list used to sit
// above everything else in this panel, so every sign-on meant scrolling past
// it. It now sits last, behind one grey summary line with its count, and
// stays collapsed until the controller opens it. The choice is remembered per
// viewer (localStorage, best effort: without storage it simply starts
// collapsed). What a controller must notice survives the collapse: radars
// on the ground (no sweep) are counted in the summary line.

const RADAR_LIST_EXPANDED_KEY = 'crc-desktop-radar-list-expanded';

/** Whether the viewer last left the radar list open. Collapsed when storage is missing or unreadable. */
export function isRadarListExpanded() {
  try { return localStorage.getItem(RADAR_LIST_EXPANDED_KEY) === '1'; } catch (_) { return false; }
}

/** Remembers the open/closed choice; a storage failure only loses the memory, never the click. */
export function setRadarListExpanded(expanded) {
  _radarListExpanded = !!expanded;
  try { localStorage.setItem(RADAR_LIST_EXPANDED_KEY, _radarListExpanded ? '1' : '0'); } catch (_) { /* no storage */ }
  renderCoverageList();
}

let _radarListExpanded = isRadarListExpanded();

/**
 * The summary line's text, e.g. `RADARS · 214 · 2 GND ▸`. Ground radars are
 * named because they are in the list but give no picture; the caret is
 * left out when there is nothing to open.
 */
export function radarListSummary(radars, expanded) {
  const n = radars.length;
  const ground = radars.filter(r => r.onGround).length;
  const parts = ['RADARS', String(n)];
  if (ground > 0) parts.push(`${ground} GND`);
  const text = parts.join(' · ');
  return n === 0 ? text : `${text} ${expanded ? '▾' : '▸'}`;
}

function renderRadarListHeader(radars) {
  const $header = document.getElementById('radar-list-header');
  if (!$header) return;
  $header.textContent = radarListSummary(radars, _radarListExpanded);
  $header.title = radars.length === 0 ? '' : (_radarListExpanded ? 'Hide the radar list' : 'Show the radar list');
}

function toggleRadarList() {
  if (getActiveRadars().length === 0) return; // nothing to open; the empty-state line is always shown
  setRadarListExpanded(!_radarListExpanded);
}

/**
 * The radars the Positions we are signed on to grant us, and why. An empty list is a real
 * answer, not a failure: a Ground or Clearance Delivery controller has no
 * scope, and saying which Position would give them one is more use than an
 * empty box. That answer is one line and is shown even while the list is
 * collapsed; the rows themselves are drawn either way and only hidden.
 */
export function renderCoverageList() {
  const $list = document.getElementById('radar-active-list');
  const radars = getActiveRadars();
  renderRadarListHeader(radars);
  if (!$list) return;
  $list.innerHTML = '';
  $list.style.display = (radars.length === 0 || _radarListExpanded) ? '' : 'none';

  if (radars.length === 0) {
    const $empty = document.createElement('div');
    $empty.className = 'radar-empty';
    $empty.textContent = coverageSignedOnPositions.length === 0
      ? 'No radar coverage.'
      : `No radar coverage. ${coverageSignedOnPositions.map(p => p.positionId).join(', ')} ${coverageSignedOnPositions.length === 1 ? 'works' : 'work'} no scope.`;
    $list.appendChild($empty);
    return;
  }

  for (const r of [...radars].sort((a, b) => a.label.localeCompare(b.label))) {
    const isGnd = !!r.onGround;
    const $row = document.createElement('div');
    $row.className = 'radar-row radar-row-coverage' + (isGnd ? ' disabled' : '');

    const $label = document.createElement('span');
    $label.className = 'radar-row-label';
    $label.textContent = r.label + (isGnd ? ' GND' : '');

    // Which of the Positions we are signed on to put this radar in the list — the answer to
    // "why am I seeing this", which a checkbox never had to explain.
    const $via = document.createElement('span');
    $via.className = 'radar-row-via';
    $via.textContent = (r.grantedBy || []).join('/');

    const $range = document.createElement('span');
    $range.className = 'radar-row-range';
    $range.textContent = `${Math.round(r.rangeM / NM_M)}nm`;
    $range.title = `${TYPE_LABELS[r.type] || r.type.toUpperCase()} — range in crc-sync's model, not the real site's`;

    $row.appendChild($label);
    $row.appendChild($via);
    $row.appendChild($range);
    $row.addEventListener('mouseenter', () => showLosProfile(r, $row));
    $row.addEventListener('mouseleave', () => hideLosProfile());
    $list.appendChild($row);
  }
}


// The panels this radar list can drive open/closed. Every row is rendered
// identically (label + slider + pin) regardless of whether anything else
// (a radar, for Airport — see dock.js's RADAR_TYPE_TO_PANEL) also drives
// that panel's open/closed state; the slider always reflects live dock
// state either way, so a separate radar-only status readout would just be
// a second way of displaying the same bit. Labels read from dock.js's
// PANEL_TITLES (the single source of truth for panel names) — a function,
// not a top-level const, because dock.js loads after this file and
// PANEL_TITLES wouldn't exist yet if this array were built at parse time
// instead of when a panel actually needs rendering.
function panelControlRows() {
  return [
    { id: 'settings', label: PANEL_TITLES.settings },
    { id: 'strips',   label: PANEL_TITLES.strips },
    { id: 'airport',  label: PANEL_TITLES.airport },
    { id: 'radio2',   label: PANEL_TITLES.radio2 },
    { id: 'airspace', label: PANEL_TITLES.airspace },
    { id: 'frequencies', label: PANEL_TITLES.frequencies },
    { id: 'par',      label: PANEL_TITLES.par },
  ];
}

/** The open maps, each with its switch, and a button for each that the held Positions work on. */
function mapRows() {
  const { maps, full, offered } = openMaps();
  const box = document.createElement('div'); box.className = 'panel-maps';
  const title = document.createElement('div'); title.className = 'radar-panel-title'; title.textContent = 'Maps';
  box.append(title);
  for (const { id, title: name } of maps) {
    const row = document.createElement('div'); row.className = 'panel-ctrl-row'; row.dataset.map = id;
    const label = document.createElement('span'); label.className = 'panel-ctrl-label'; label.textContent = name;
    const toggle = document.createElement('label'); toggle.className = 'toggle';
    const on = document.createElement('input'); on.type = 'checkbox'; on.checked = true;
    on.addEventListener('change', () => closeMap(id));
    const slider = document.createElement('span'); slider.className = 'toggle-slider';
    toggle.append(on, slider); row.append(label, toggle); box.append(row);
  }
  const add = document.createElement('div'); add.className = 'panel-maps-add';
  for (const map of offered) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = `+ ${mapLabel(map)}`; b.disabled = full;
    b.addEventListener('click', () => addMap(map));
    add.append(b);
  }
  box.append(add);
  return box;
}

export function renderPanelControls() {
  const $panels = document.getElementById('panel-controls');
  if (!$panels) return;
  $panels.innerHTML = '';

  for (const { id, label } of panelControlRows()) {
    const $row = document.createElement('div');
    $row.className = 'panel-ctrl-row';

    const $label = document.createElement('span');
    $label.className = 'panel-ctrl-label';
    $label.textContent = label;
    $label.addEventListener('click', () => {
      toggleDockPanel(id, !isDockPanelOpen(id));
      renderPanelControls();
    });
    $row.appendChild($label);

    const $toggle = document.createElement('label');
    $toggle.className = 'toggle';
    const $cb = document.createElement('input');
    $cb.type = 'checkbox';
    $cb.checked = isDockPanelOpen(id);
    $cb.addEventListener('click', e => e.stopPropagation());
    $cb.addEventListener('change', () => toggleDockPanel(id, $cb.checked));
    const $slider = document.createElement('span');
    $slider.className = 'toggle-slider';
    $toggle.appendChild($cb);
    $toggle.appendChild($slider);
    $row.appendChild($toggle);

    const $pin = document.createElement('button');
    $pin.className = 'panel-pin-btn' + (isPanelPinned(id) ? ' pinned' : '');
    $pin.textContent = 'PIN';
    $pin.title = 'Keep open regardless of radar state';
    $pin.addEventListener('click', (e) => {
      e.stopPropagation();
      setPanelPinned(id, !isPanelPinned(id));
      renderPanelControls();
    });
    $row.appendChild($pin);

    $panels.appendChild($row);
  }
  $panels.appendChild(mapRows());
}

// Now a normal dockview panel, reached via the topbar Panels-control button
// (dock.js's wirePanelButtons/toggleOrFocusPanel) — no open/close
// class toggling or outside-click handling needed here any more.
export function initRadarPanel() {
  document.getElementById('radar-list-header')?.addEventListener('click', toggleRadarList);

  renderCoverageList();
  renderPanelControls();

  return {
    // Refresh every time the tab becomes active — coverage, panel statuses and
    // pins may all have drifted while this panel was in the background (a
    // colleague taking a Position changes what an Observer here can see, and a
    // panel may have been closed or pinned from its own tab).
    onShow: () => {
      renderCoverageList();
      renderPanelControls();
    },
    onClose: hideLosProfile,
  };
}

