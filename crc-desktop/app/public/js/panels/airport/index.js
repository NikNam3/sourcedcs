'use strict';

// An airport panel (PANELS -> AIRPORT, dock component `airport`; as many as the controller opens, docs/adr/0205; V26-PLAN-4A step 9; DES-V26
// §7.1; mockup docs/wip/V26-AIRPORT-mockup.html). It shows one of the fields of the Facilities this session's hats work (their field places,
// crc-sync session-view.js), picked in its header when there are several. Per field: RUNWAY (runway-section.js), WEATHER (weather-section.js)
// and ATIS (atis-section.js), one grey line each, opened with a click; then the theater's transition altitude and the magnetic variation at
// the field. Nothing held: the panel says so. NAVAIDS and FIELD (NOTAMs, bird watch) come with §7.4. The map draws an extended centreline
// for each field shown (centerline.js).

import { magneticVariationAt } from '../../magnetic.js';
import { missionData } from '../../picture.js';
import { settings } from '../../settings.js';
import { createStationPanels } from '../../station-panels.js';
import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { element } from '../flight/element.js';
import { flightPlaces } from '../flight/flight-store.js';
import { createStationSelect } from '../station-select.js';
import { atisSection } from './atis-section.js';
import { noteCenterline } from './centerline.js';
import { landingEnd, runwaySection } from './runway-section.js';
import { weatherSection } from './weather-section.js';

const FT_PER_M = 3.28084;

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
 * The field a panel is for: the one it was for, held or not; when that is not held, one that is and no other panel is for. A panel left without
 * shows the first field held and stays for its own: the Positions come back one field at a time after a sign-off or a lost link.
 * @param {string[]} fields held @param {string|null} own @param {(string|null)[]} others what the other panels are for
 */
export const ownField = (fields, own, others) => (fields.includes(own) ? own : fields.find(f => !others.includes(f)) ?? own);

function openPanel(root, nameTab) {
  const open = new Set(['atis']);
  const picker = createStationSelect({ label: 'Airfield', onPick: (field) => { panel.own = field; render(); } });
  const head = element('div', 'ap-hdr'), id = element('span', 'ap-id'), sub = element('span', 'ap-sub'), body = element('div', 'ap-body');
  head.append(picker.element, id, sub);
  root.append(head, body);

  function render() {
    const fields = fieldsHeld();
    panel.own = ownField(fields, panel.own, airportPanels.all().filter(p => p !== panel).map(p => p.own));
    const field = fields.includes(panel.own) ? panel.own : fields[0] ?? null;
    nameTab(field);
    const apt = field ? airportOf(field) : null;
    noteCenterline(panel, apt, field ? landingEnd(field) : null);
    head.hidden = !field;
    if (!field) { body.replaceChildren(element('div', 'ap-none', 'NO FIELD HELD'), theaterLine(null)); return; }
    picker.update(fields.map(f => ({ id: f, text: f })), field);
    id.textContent = field;
    id.hidden = fields.length > 1; // the dropdown says it
    sub.textContent = apt ? `${apt.name} · ${Math.round((apt.elev ?? 0) * FT_PER_M).toLocaleString('en-US')} ft` : '';
    const ui = (section) => ({ open: open.has(section), onToggle: (x) => { if (!open.delete(x)) open.add(x); render(); } });
    body.replaceChildren(runwaySection(field, ui('rwy')), weatherSection(field, ui('wx')), atisSection(field, ui('atis')), theaterLine(apt));
  }

  const panel = { own: null, render, close() { noteCenterline(panel, null, null); } };
  return panel;
}

export const airportPanels = createStationPanels('airport', { open: openPanel });
onEfspChanged(['flights', 'snapshot', 'airport'], airportPanels.renderAll, { order: ORDER.PANEL });
