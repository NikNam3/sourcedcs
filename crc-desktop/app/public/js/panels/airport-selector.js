'use strict';
import { markEfspChanged } from './efsp/efsp-change-bus.js';
import { escapeHtml } from '../html-escape.js';
import { requestTrueFromMagnetic } from '../magnetic.js';

import { $aptDisplay, updateAptDisplay, updateTopbarUI } from './topbar.js';
import { _setApproachRwyCourse, _setApproachRwyCourseTrue, _setSelectedApt, approachRwyCourse, selectedApt } from '../view-state.js';
import { missionData } from '../picture.js';
import { everyDocument, placeInWindowOf, windowOf } from '../windows.js';
import { observationOf, weatherReason } from './airport/airport-state.js';
import { reasonText, weatherLine } from './airport/weather-text.js';

// ── Airport selector (topbar dropdown + runway course input) and the
// airport-weather popup shown when left-clicking an airport label on the
// map. Split out of the former ui.js "god file" (history).

const HELIPAD_PATTERN = /helipad|farp|fob/i;

/** `selected` found again by its name in `airports`; the old object when the list does not have it (or nothing is selected). */
function reselectByName(selected, airports) {
  if (!selected) return selected;
  const found = (airports || []).find(a => a && a.name === selected.name);
  return found || selected;
}

/**
 * New mission data: the topbar's airport is looked up again by its name, so an ICAO a later message fills in (crc-sync
 * can send the airports before the SOT names the theater, every `icao` null) is picked up.
 */
export function reselectTopbarAirport(airports) {
  _setSelectedApt(reselectByName(selectedApt, airports));
}

function populateAptDropdown($dd) {
  const $list  = document.getElementById('apt-list');
  const search = (document.getElementById('apt-search') || {}).value || '';
  const term   = search.trim().toLowerCase();
  $list.innerHTML = '';

  const airports = (missionData && missionData.airports) || [];
  const sorted   = [...airports]
    .filter(a => a.lat && a.lon && a.name !== 'H' && !HELIPAD_PATTERN.test(a.name))
    .sort((a, b) => (a.icao || a.name).localeCompare(b.icao || b.name))
    .filter(a => {
      if (!term) return true;
      return (a.icao  || '').toLowerCase().includes(term)
          || (a.name  || '').toLowerCase().includes(term);
    });

  if (sorted.length === 0) {
    const el = document.createElement('div');
    el.className   = 'apt-option';
    el.style.color = '#2a4a2a';
    el.textContent = term ? 'NO MATCH' : 'NO AIRPORTS';
    $list.appendChild(el);
    return;
  }

  for (const a of sorted) {
    const el       = document.createElement('div');
    const isActive = selectedApt && selectedApt.name === a.name;
    el.className   = 'apt-option' + (isActive ? ' active' : '');
    const code = document.createElement('span');
    code.textContent = a.icao || a.name;
    const full = document.createElement('span');
    full.className = 'apt-opt-name';
    full.textContent = a.icao ? a.name : '';
    el.append(code, full);
    el.addEventListener('click', () => {
      _setSelectedApt(a);
      $dd.classList.remove('open');
      updateAptDisplay();
      updateTopbarUI();
      resolveApproachCourse();
      markEfspChanged('map');
    });
    $list.appendChild(el);
  }
}

function openAptDropdown() {
  const $dd     = document.getElementById('apt-dropdown');
  const $search = document.getElementById('apt-search');
  $search.value = '';
  populateAptDropdown($dd);
  const rect = $aptDisplay.getBoundingClientRect();
  $dd.style.left = rect.left + 'px';
  $dd.classList.add('open');
  // Focus search after transition settles
  setTimeout(() => $search.focus(), 30);
}

export function initAptSelector() {
  const $dd     = document.getElementById('apt-dropdown');
  const $search = document.getElementById('apt-search');

  $aptDisplay.addEventListener('click', (e) => {
    e.stopPropagation();
    if ($dd.classList.contains('open')) { $dd.classList.remove('open'); return; }
    openAptDropdown();
  });
  everyDocument.addEventListener('click', () => $dd.classList.remove('open'));

  // Live search filtering — stop propagation so the document click doesn't close
  $search.addEventListener('input', () => populateAptDropdown($dd));
  $search.addEventListener('click', e => e.stopPropagation());
}

// ── Approach vector (runway course input) ─────────────────────────────────
// The course is typed MAGNETIC. The map draws in true, and a typed magnetic
// value is converted by crc-sync, never here (its docs/adr/0085): until the
// answer comes back, no approach vector is drawn.

let _approachCourseReq = 0;

export function resolveApproachCourse() {
  const req = ++_approachCourseReq;
  _setApproachRwyCourseTrue(null);
  if (approachRwyCourse == null || !selectedApt) return;
  requestTrueFromMagnetic(approachRwyCourse, selectedApt.lat, selectedApt.lon).then((t) => {
    if (req !== _approachCourseReq) return; // a newer entry replaced it
    _setApproachRwyCourseTrue(t);
    markEfspChanged('map');
  });
}

export function initRwyInput() {
  const $rwyInput = document.getElementById('rwy-input');
  if (!$rwyInput) return;

  $rwyInput.addEventListener('input', () => {
    const val = parseInt($rwyInput.value, 10);
    _setApproachRwyCourse((!isNaN(val) && val >= 0 && val <= 360) ? val % 360 : null);
    resolveApproachCourse();
    markEfspChanged('map');
  });
  $rwyInput.addEventListener('click', e => e.stopPropagation());
}

// ── Airport weather popup ─────────────────────────────────────────────────
// Shown when the user left-clicks an airport label on the map: crc-sync's observation of the airport (its ICAO), from
// the mission's weather (the airport-state message, panels/airport/airport-state.js; docs/adr/0189), in the airport
// panel's words (weather-text.js). An airport without an ICAO, or no weather: why, in grey.

/** @param {HTMLElement} [host] the map clicked: the popup opens in its window */
export function showAptWeatherPanel(label, icao, clientX, clientY, host) {
  const panel = everyDocument.getElementById('apt-weather-panel');
  if (!panel) return;
  if (host) placeInWindowOf(panel, host);
  const { innerWidth, innerHeight } = windowOf(panel);

  panel.innerHTML =
    `<div class="awp-header"><span class="awp-label">${escapeHtml(label)}</span>` +
    `<button class="awp-close" id="awp-close">✕</button></div>` +
    `<div class="awp-body" id="awp-body"></div>`;

  // Position near click, keep inside viewport
  const W = 170, H = 120;
  let left = clientX + 12;
  let top  = clientY + 12;
  if (left + W > innerWidth)  left = clientX - W - 4;
  if (top  + H > innerHeight) top  = clientY - H - 4;
  panel.style.left    = left + 'px';
  panel.style.top     = top  + 'px';
  panel.style.display = 'block';

  everyDocument.getElementById('awp-close').addEventListener('click', closeAptWeatherPanel);

  const body = everyDocument.getElementById('awp-body');
  const o = observationOf(icao);
  const row = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; return d; };
  if (!o) {
    const reason = weatherReason();
    const why = !icao ? 'no ICAO' : reason === null || reason === 'OK' ? 'no weather' : reasonText(reason);
    body.replaceChildren(row('awp-err', why.toUpperCase()));
    return;
  }
  const line = weatherLine(o);
  body.replaceChildren(row('awp-row awp-v', line.value), row('awp-row awp-v', line.extra));
}

export function closeAptWeatherPanel() {
  const panel = everyDocument.getElementById('apt-weather-panel');
  if (panel) panel.style.display = 'none';
}
