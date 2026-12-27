'use strict';
import { NM_M } from '../geo.js';
import { everyDocument } from '../windows.js';
import { PANEL_TITLES, addMap, addPanelCopy, hasRoomForCopy, isDockPanelOpen, mapRows, showMap, toggleDockPanel } from '../dock-handle.js';
import { onEfspChanged } from './efsp/efsp-change-bus.js';
import { shipIds } from './ship/ship-reads.js';
import { SHIP_PANELS } from './ship/ship-panels.js';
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
  const $header = everyDocument.getElementById('radar-list-header');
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
  const $list = everyDocument.getElementById('radar-active-list');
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


/** The rows of today: a ship's panels are offered only to a session with a ship. */
const panelRows = () => [...PANEL_ROWS, ...(shipIds().length ? Object.keys(SHIP_PANELS) : [])];
const PANEL_ROWS = ['settings', 'strips', 'airport', 'radio2', 'airspace', 'frequencies', 'par', 'altitude'];

/** A row: its name and a slider that is on while it is open. Both do the same. A row never goes by its own slider. `buttons` stand before it. */
function openRow(name, { open, fixed = false, set, buttons = [] }) {
  const row = document.createElement('div'); row.className = 'panel-ctrl-row'; row.dataset.panel = name;
  const label = document.createElement('span'); label.className = 'panel-ctrl-label'; label.textContent = name;
  const toggle = document.createElement('label'); toggle.className = 'toggle';
  const on = document.createElement('input'); on.type = 'checkbox'; on.checked = open; on.disabled = fixed;
  const slider = document.createElement('span'); slider.className = 'toggle-slider';
  const change = (to) => { set(to); renderPanelControls(); };
  label.addEventListener('click', () => { if (!fixed) change(!open); });
  on.addEventListener('change', () => change(on.checked));
  toggle.append(on, slider);
  row.append(label, ...buttons, toggle);
  return row;
}

/** `+` beside the slider of a map or panel that is open and may be open several times. Each one closes by the X on its tab. */
function anotherButton(name, { full, add }) {
  const button = document.createElement('button'); button.type = 'button'; button.textContent = '+';
  button.className = 'panel-row-btn';
  button.title = `Another ${name}, with a view of its own`;
  button.disabled = full;
  button.addEventListener('click', () => { add(); renderPanelControls(); });
  return button;
}

/** @param {string} id */
function panelRow(id) {
  const open = isDockPanelOpen(id), room = hasRoomForCopy(id);
  const buttons = open && room !== null ? [anotherButton(PANEL_TITLES[id], { full: !room, add: () => addPanelCopy(id) })] : [];
  return openRow(PANEL_TITLES[id], { open, set: (on) => toggleDockPanel(id, on), buttons });
}

const mapRow = ({ map, label, open, full, stays }) => openRow(label, { open, fixed: open ? stays : full, set: (on) => showMap(map, on), buttons: open ? [anotherButton(label, { full, add: () => addMap(map) })] : [] });

/** The radio without the maps, the client's other window (docs/adr/0161 §1). Electron only. */
function radioOnlyButton() {
  const button = document.createElement('button'); button.type = 'button'; button.className = 'panel-row-btn panel-radio-only'; button.id = 'set-radio-only'; button.textContent = 'RADIO ONLY';
  button.title = 'Closes the maps and the panels and opens the radio alone';
  button.addEventListener('click', () => window.crcLaunch.switchTo('radio'));
  return button;
}

let drawn = '';

export function renderPanelControls() {
  const box = everyDocument.getElementById('panel-controls');
  if (!box) return;
  const maps = mapRows();
  // Asked at every layout change: rows made anew under the pointer would lose a click.
  const now = JSON.stringify([panelRows().map(id => [id, isDockPanelOpen(id), hasRoomForCopy(id)]), maps]);
  if (now === drawn) return;
  drawn = now;
  const title = document.createElement('div'); title.className = 'radar-panel-title panel-maps-title'; title.textContent = 'Maps'; title.title = 'Ctrl+Tab: the next of the maps stacked in one place';
  box.replaceChildren(
    ...panelRows().map(panelRow),
    ...(maps.length ? [title] : []),
    ...maps.map(mapRow),
    ...(window.crcLaunch ? [radioOnlyButton()] : []));
}

// Now a normal dockview panel, reached via the topbar Panels-control button
// (dock.js's wirePanelButtons/toggleOrFocusPanel) — no open/close
// class toggling or outside-click handling needed here any more.
onEfspChanged('flights', renderPanelControls);

export function initRadarPanel() {
  everyDocument.getElementById('radar-list-header')?.addEventListener('click', toggleRadarList);

  renderCoverageList();
  renderPanelControls();

  return {
    // Refresh every time the tab becomes active — coverage, panel statuses and
    // rows may all have drifted while this panel was in the background (a
    // colleague taking a Position changes what an Observer here can see, and a
    // panel may have been closed from its own tab).
    onShow: () => {
      renderCoverageList();
      renderPanelControls();
    },
    onClose: hideLosProfile,
  };
}

