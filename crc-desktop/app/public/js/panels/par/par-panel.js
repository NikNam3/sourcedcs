'use strict';

// A PAR panel (PANELS -> PAR, dock component `par`; as many as the controller opens, each with its own approach, flight and zoom; crc-sync docs/adr/0190, V26-PLAN-PAR §4.7; decisions H115, H116,
// H141; ADR 0123, 0139). It draws the server's PAR picture (par-store.js): the header (par-header.js), the readout
// (par-readout.js) and two scopes (par-scope.js), and holds no rule: who is on a final, which approach applies, the values
// and their limits are the server's. The approach shown is the one a value is being typed for, else the controller's
// pick, else the one shown before while it has a flight (par-model.js); the flight shown is the selected strip's when it is
// worked here, else the controller's pick, else the one nearest touchdown.
//
// Scopes: touchdown fixed at the left; the wheel zooms the range of both, Shift+wheel this scope's vertical. Autoscale
// (Settings -> PAR) keeps the track at the golden-ratio point until the window is 10 NM; a manual zoom of what autoscale
// sets pauses it and a double-click resumes it. The no-plot age grows between frames, so the panel redraws twice a second.

import { PANEL_TITLES } from '../../dock-handle.js';
import { copyTitle } from '../../panel-copies.js';
import { getSetting, registerSettingsTab } from '../../settings-registry.js';
import { onEfspChanged } from '../efsp/efsp-change-bus.js';
import { flightHats, flightRecord, optionsAt } from '../flight/flight-store.js';
import { selectStrip, selectedStrip } from '../flight/selection.js';
import { sendTyped } from '../flight/strip-actions.js';
import { refusalWords } from '../flight/refusal-words.js';
import { openParPicks, parPicture } from './par-store.js';
import {
  DEFAULT_VIEW, PAR_DEFAULTS, autoscaleView, headingsModel, noPlotState, rangeAtDaNm, readoutModel, severity, shownApproach,
  shownFlight, valuesOf, zoomPausesAutoscale, zoomView,
} from './par-model.js';
import { approachName, parEditedApproach, renderHeader, valueEditor } from './par-header.js';
import { renderReadout } from './par-readout.js';
import { drawScope } from './par-scope.js';

const TICK_MS = 500;

registerSettingsTab('par', [
  { key: 'parAutoscale', type: 'toggle', label: 'Autoscale', default: PAR_DEFAULTS.autoscale, onChange: () => { _panels.forEach(p => p.resume()); renderParPanels(); } },
  { key: 'parTolElHigh', type: 'number', label: 'Elevation tolerance above', unit: '°', default: PAR_DEFAULTS.tolElHighDeg, min: 0.1, max: 3, step: 0.1, onChange: () => renderParPanels() },
  { key: 'parTolElLow', type: 'number', label: 'Elevation tolerance below', unit: '°', default: PAR_DEFAULTS.tolElLowDeg, min: 0.1, max: 3, step: 0.1, onChange: () => renderParPanels() },
  { key: 'parTolAz', type: 'number', label: 'Azimuth tolerance ±', unit: '°', default: PAR_DEFAULTS.tolAzDeg, min: 0.1, max: 5, step: 0.1, onChange: () => renderParPanels() },
], { label: 'PAR' }); // the settings tab's label, not a Position id

const _panels = new Set();     // the open ones
const _firstSeen = new Map();   // flightId -> when it first came (no plot for 3 s since then is amber)

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
}

const num = (key, fallback) => { const v = getSetting(key); return typeof v === 'number' && Number.isFinite(v) ? v : fallback; };
const nameOf = (flightId) => flightRecord(flightId)?.callsign ?? '';

/** One panel in `root`, an element of its own. @returns {{ render: () => void, shown: () => object|null, resume: () => void, close: () => void }} `resume`: autoscale goes on */
function openPanel(root) {
  const picks = openParPicks();
  let els = null;
  let resize = null;   // the scopes' ResizeObserver, one at a time
  let view = { ...DEFAULT_VIEW };
  let paused = false;
  let shownKey = null; // approach and flight last drawn: a new one resumes autoscale
  /** The approach a value is being typed for in this panel. */
  const editedHere = () => (els ? parEditedApproach(els.header) : null);

  function scope(kind) {
    const box = el('div', 'par-scope');
    box.dataset.parScope = kind;
    const win = el('span', 'par-win', '');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'par-svg');
    box.append(el('span', 'par-cap', kind === 'el' ? 'ELEVATION' : 'AZIMUTH'), win, svg);
    box.addEventListener('wheel', (e) => {
      e.preventDefault();
      view = zoomView(view, kind, e.shiftKey, e.deltaY);
      if (getSetting('parAutoscale') && zoomPausesAutoscale(kind, e.shiftKey)) paused = true;
      render();
    }, { passive: false });
    box.addEventListener('dblclick', (e) => {
      e.preventDefault();
      paused = false;
      view = getSetting('parAutoscale') ? { ...view, azMaxDeg: DEFAULT_VIEW.azMaxDeg } : { ...DEFAULT_VIEW };
      render();
    });
    return { box, win, svg };
  }

  function build() {
    const header = el('div', 'par-head');
    const readout = el('div', 'par-readout');
    const scopes = el('div', 'par-scopes');
    const elScope = scope('el');
    const azScope = scope('az');
    scopes.append(elScope.box, azScope.box);
    root.replaceChildren(header, readout, scopes);
    els = { header, readout, scopes, el: elScope, az: azScope };
    resize?.disconnect();
    if (typeof ResizeObserver === 'function') {
      resize = new ResizeObserver(() => render());
      resize.observe(elScope.box);
      resize.observe(azScope.box);
    }
  }

  function windowText(kind, autoscale) {
    const span = kind === 'el' ? `0–${Math.round(view.hMax)} ft` : `±${+view.azMaxDeg.toPrecision(2)}°`;
    return `0–${view.rMax.toFixed(1)} NM · ${span}${autoscale ? (paused ? ' · AUTO paused' : ' · AUTO') : ''}`;
  }

  /**
   * A flight chip: the scopes show that flight. While a strip worked here is selected the scopes follow it, so the selection
   * moves too: the flight shown and the one the typed words go to are the same.
   */
  function pickFlight(approachId, flightId) {
    picks.pickFlight(flightId);
    const flights = parPicture().approaches.find(a => a.id === approachId)?.flights ?? [];
    const next = flights.find(f => f.flightId === flightId);
    const selected = selectedStrip()?.id;
    if (next && flights.some(f => f.flightId === selected)) selectStrip(next.flightId, next.positionId);
    render();
  }

  /** The header, left alone while a value of this approach is being typed in it (`force`: the editor asked for it). */
  function drawHeader(approaches, approach, flight, force) {
    if (editedHere() === approach.id && !force && els.header.childElementCount) return;
    const editor = valueEditor(approach.id, flightHats(), optionsAt);
    renderHeader(els.header, { approaches, approach, flight, nameOf, editor }, {
      pickApproach: (id) => { picks.pickApproach(id); render(); },
      pickFlight: (id) => pickFlight(approach.id, id),
      send: (hat, placeId, text) => sendTyped(hat, placeId, text),
      refusalText: (ack) => (ack?.refusal ? refusalWords(ack.refusal) : ''),
      redraw: () => render(true),
    });
  }

  /** Draws the panel from the PAR picture. Called on every `par` frame, flights or selection change, setting, zoom and tick. */
  function render(forceHeader = false) {
    const { approaches, receivedAt } = parPicture();
    const approach = shownApproach(approaches, editedHere() ?? picks.approach, picks.shown, picks.others());
    root.dataset.empty = approach ? '' : '1';
    if (!approach) { els = null; root.replaceChildren(); return; }
    picks.shown = approach.id;
    if (!els) build();
    const now = Date.now();
    const worked = new Set(approaches.flatMap(a => a.flights.map(f => f.flightId)));
    for (const id of [..._firstSeen.keys()]) if (!worked.has(id)) _firstSeen.delete(id);
    for (const id of worked) if (!_firstSeen.has(id)) _firstSeen.set(id, now);
    const flight = shownFlight(approach, { pick: picks.flight, selected: selectedStrip()?.id ?? null });
    const key = `${approach.id}|${flight?.flightId ?? ''}`;
    if (key !== shownKey) { paused = false; shownKey = key; }
    drawHeader(approaches, approach, flight, forceHeader);

    const values = valuesOf(approach);
    const tolElHigh = num('parTolElHigh', PAR_DEFAULTS.tolElHighDeg);
    const tolElLow = num('parTolElLow', PAR_DEFAULTS.tolElLowDeg);
    const tolAz = num('parTolAz', PAR_DEFAULTS.tolAzDeg);
    const rDa = rangeAtDaNm(values);
    const plot = flight?.plot ?? null;
    const sev = severity(plot, { rDaNm: rDa, tolElHighDeg: tolElHigh, tolElLowDeg: tolElLow, tolAzDeg: tolAz });
    const np = noPlotState(flight, approach.sensor, { receivedAtMs: receivedAt, nowMs: now, firstSeenMs: flight ? _firstSeen.get(flight.flightId) : null });
    const record = flight ? flightRecord(flight.flightId) : null;
    const ro = readoutModel({ flight, approach, record: record ? { callsign: record.callsign, type: record.aircraft?.type, beacon: record.beacon } : {}, sev, noPlot: np });
    const hd = headingsModel(flight);
    els.readout.hidden = !flight;
    if (flight) renderReadout(els.readout, ro, hd, () => selectStrip(flight.flightId, flight.positionId));

    const autoscale = !!getSetting('parAutoscale');
    if (autoscale && !paused && plot) view = autoscaleView(plot, { gpaDeg: values.gpaDeg, tchFt: values.tchFt, azMaxDeg: view.azMaxDeg });
    const ctx = {
      view, values, rDa, tolElHigh, tolElLow, tolAz, plot, trail: flight?.trail ?? [], sev, noPlot: np.amber,
      elInop: ro.elInop, azInop: ro.azInop, reason: ro.inopReason, headings: hd, others: approach.others,
      otherFlights: approach.flights.filter(f => f !== flight).map(f => ({ plot: f.plot, name: nameOf(f.flightId) })),
    };
    for (const kind of ['el', 'az']) {
      els[kind].win.textContent = windowText(kind, autoscale);
      drawScope(els[kind], kind, ctx);
    }
  }

  return { render, shown: () => parPicture().approaches.find(a => a.id === picks.shown) ?? null, resume() { paused = false; }, close() { resize?.disconnect(); picks.close(); } };
}

const renderParPanels = () => _panels.forEach(p => p.render());

let _timer = null;

/** The dockview content renderer of one PAR panel. Its tab names the approach it shows (`PAR 05 LTAG`); with none it is `PAR`, `PAR 2`. */
export function createParPanel(id) {
  const element = el('div', 'par-panel dock-panel');
  const scopes = openPanel(element);
  let tab = null; // the dockview panel's api
  function nameTab() {
    const approach = scopes.shown();
    const title = approach ? `${PANEL_TITLES.par} ${approachName(approach)}` : copyTitle(PANEL_TITLES.par, id);
    if (tab && tab.title !== title) tab.setTitle(title);
  }
  const panel = { ...scopes, render() { scopes.render(); nameTab(); } };
  return {
    element,
    init({ api }) {
      _panels.add(panel);
      scopes.render();
      queueMicrotask(() => { tab = api; nameTab(); }); // dockview sets the title it was given after this returns
      _timer ??= setInterval(renderParPanels, TICK_MS);
    },
    dispose() {
      tab = null;
      panel.close();
      _panels.delete(panel);
      if (_panels.size) return;
      clearInterval(_timer);
      _timer = null;
    },
  };
}

onEfspChanged(['par', 'flights', 'selection'], renderParPanels);
