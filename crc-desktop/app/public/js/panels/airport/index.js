'use strict';

// An airport panel (PANELS -> AIRPORT, dock component `airport`; as many as the controller opens, docs/adr/0205; V26-PLAN-4A step 9; DES-V26
// §7.1; mockup docs/wip/V26-AIRPORT-mockup.html). It shows one of the fields of the Facilities this session's hats work (their field places,
// crc-sync session-view.js), picked in its header when there are several. Per field: RUNWAY (runway-section.js), WEATHER (weather-section.js)
// and ATIS (atis-section.js), one grey line each, opened with a click; then the theater's transition altitude and the magnetic variation at
// the field. Nothing held: the panel says so. NAVAIDS and FIELD (NOTAMs, bird watch) come with §7.4. The map draws an extended centreline
// for each field shown (centerline.js). While the controller types in one of a panel's inputs (an ATIS frequency) that panel is not redrawn: a
// redraw would take the input away, and its blur would send the half-typed value. It redraws once the focus leaves, or at once when the field
// is no longer held: what was typed is dropped.

import { magneticVariationAt } from '../../magnetic.js';
import { stationTab } from '../../panel-tab.js';
import { missionData } from '../../picture.js';
import { settings } from '../../settings.js';
import { windowOf } from '../../windows.js';
import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { element } from '../flight/element.js';
import { flightPlaces } from '../flight/flight-store.js';
import { createStationSelect } from '../station-select.js';
import { atisInputs, atisSection, dropTypedAtis } from './atis-section.js';
import { noteCenterline } from './centerline.js';
import { landingEnd, runwaySection } from './runway-section.js';
import { weatherSection } from './weather-section.js';

const FT_PER_M = 3.28084;
const _panels = new Set(); // the open ones, in the order they were opened

const fieldsHeld = () => flightPlaces().filter(p => p.placeKind === 'field').map(p => p.id).sort();
const airportOf = (icao) => (missionData?.airports ?? []).find(a => a.icao === icao) ?? null;

/** The theater's transition altitude and the variation at the field (crc-sync docs/adr/0085), read-only. */
function theaterLine(apt) {
  const ta = settings.transitionAltFt;
  const v = magneticVariationAt(apt ? apt.lat : undefined, apt ? apt.lon : undefined);
  const parts = [`TA ${ta != null ? `${ta.toLocaleString('en-US')} ft` : '—'}`, `VAR ${v == null ? '—' : `${Math.abs(v).toFixed(1)}°${v >= 0 ? 'E' : 'W'}`}`];
  return element('div', 'ap-theater', parts.join(' · '));
}

/**
 * The field a panel shows: the one it showed, while that is held; else the first no other panel shows, else the first.
 * @param {string[]} fields held @param {string|null} kept @param {(string|null)[]} others what the other panels show
 */
export const shownField = (fields, kept, others) => (fields.includes(kept) ? kept : fields.find(f => !others.includes(f)) ?? fields[0] ?? null);

const typingIn = (root) => { const at = windowOf(root).document.activeElement; return at?.tagName === 'INPUT' && root.contains(at); };

function openPanel(root, tab) {
  const open = new Set(['atis']), inputs = atisInputs();
  const picker = createStationSelect({ label: 'Airfield', onPick: (field) => { panel.field = field; draw(); } });
  const head = element('div', 'ap-hdr'), id = element('span', 'ap-id'), sub = element('span', 'ap-sub'), body = element('div', 'ap-body');
  head.append(picker.element, id, sub);
  root.append(head, body);
  let held = false;

  /** With no field held (signed off, the link gone) it keeps in mind which it was. */
  function draw() {
    const fields = fieldsHeld();
    if (fields.length) panel.field = shownField(fields, panel.field, [..._panels].filter(p => p !== panel).map(p => p.field));
    const field = fields.length ? panel.field : null;
    tab.name(field);
    const apt = field ? airportOf(field) : null;
    noteCenterline(panel, apt, field ? landingEnd(field) : null);
    head.hidden = !field;
    if (!field) { body.replaceChildren(element('div', 'ap-none', 'NO FIELD HELD'), theaterLine(null)); return; }
    picker.update(fields.map(f => ({ id: f, text: f })), field);
    id.textContent = field;
    id.hidden = fields.length > 1; // the dropdown says it
    sub.textContent = apt ? `${apt.name} · ${Math.round((apt.elev ?? 0) * FT_PER_M).toLocaleString('en-US')} ft` : '';
    const ui = (section) => ({ open: open.has(section), onToggle: (x) => { if (!open.delete(x)) open.add(x); draw(); } });
    body.replaceChildren(runwaySection(field, ui('rwy')), weatherSection(field, ui('wx')), atisSection(field, ui('atis'), inputs), theaterLine(apt));
  }

  function render() {
    if (typingIn(root)) {
      if (fieldsHeld().includes(panel.field)) { held = true; return; }
      dropTypedAtis(inputs, panel.field);
    }
    held = false;
    draw();
  }
  root.addEventListener('focusout', () => { if (held) setTimeout(() => { if (_panels.has(panel)) panel.render(); }); });

  const panel = { field: null, render };
  return panel;
}

/** The dockview content renderer of one airport panel. Its tab names the field it shows (`AIRPORT LTAG`). */
export function createAirportPanel(id) {
  const root = element('div', 'airport-panel dock-panel');
  const tab = stationTab('airport', id), panel = openPanel(root, tab);
  return {
    element: root,
    init({ api }) {
      _panels.add(panel);
      tab.attach(api);
      panel.render();
    },
    dispose() {
      _panels.delete(panel);
      tab.detach();
      noteCenterline(panel, null, null);
    },
  };
}

onEfspChanged(['flights', 'snapshot', 'airport'], () => _panels.forEach(p => p.render()), { order: ORDER.PANEL });
