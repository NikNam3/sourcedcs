'use strict';

// The airport panel (V26-PLAN-4A step 9; DES-V26 §7.1; mockup docs/wip/V26-AIRPORT-mockup.html, dock id `airport`): the
// fields of the Facilities this session's hats work (their field places, crc-sync session-view.js), a tab each when
// there are several, no picker. Per field: RUNWAY (runway-section.js), WEATHER (weather-section.js) and ATIS
// (atis-section.js), one grey line each, opened with a click; then the theater's transition altitude and the magnetic
// variation at the field. Nothing held: the panel says so. NAVAIDS and FIELD (NOTAMs, bird watch) come with §7.4.
// The map's extended centreline follows the shown field (centerline.js). While the controller types in one of the panel's
// inputs (an ATIS frequency) the panel is not redrawn: a redraw would take the input away, and its blur would send the
// half-typed value. It redraws once the focus leaves, or at once when the field is no longer held: what was typed is dropped.

import { magneticVariationAt } from '../../magnetic.js';
import { missionData } from '../../picture.js';
import { settings } from '../../settings.js';
import { windowOf } from '../../windows.js';
import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { element } from '../flight/element.js';
import { flightPlaces } from '../flight/flight-store.js';
import { atisSection, dropTypedAtis } from './atis-section.js';
import { noteCenterline } from './centerline.js';
import { landingEnd, runwaySection } from './runway-section.js';
import { weatherSection } from './weather-section.js';

const FT_PER_M = 3.28084;
const _open = new Set(['atis']);
let _field = null;

const fieldsHeld = () => flightPlaces().filter(p => p.placeKind === 'field').map(p => p.id).sort();
const airportOf = (icao) => (missionData?.airports ?? []).find(a => a.icao === icao) ?? null;

/** The theater's transition altitude and the variation at the field (crc-sync docs/adr/0085), read-only. */
function theaterLine(apt) {
  const ta = settings.transitionAltFt;
  const v = magneticVariationAt(apt ? apt.lat : undefined, apt ? apt.lon : undefined);
  const parts = [`TA ${ta != null ? `${ta.toLocaleString('en-US')} ft` : '—'}`, `VAR ${v == null ? '—' : `${Math.abs(v).toFixed(1)}°${v >= 0 ? 'E' : 'W'}`}`];
  return element('div', 'ap-theater', parts.join(' · '));
}

function header(field, apt) {
  const head = element('div', 'ap-hdr');
  head.append(element('span', 'ap-id', field));
  if (apt) head.append(element('span', 'ap-sub', `${apt.name} · ${Math.round((apt.elev ?? 0) * FT_PER_M).toLocaleString('en-US')} ft`));
  return head;
}

function tabs(fields, redraw) {
  const row = element('div', 'ap-tabs');
  for (const f of fields) {
    const tab = element('button', f === _field ? 'ap-tab on' : 'ap-tab', f);
    tab.addEventListener('click', () => { _field = f; redraw(); });
    row.append(tab);
  }
  return row;
}

function draw(root) {
  const fields = fieldsHeld();
  if (!fields.includes(_field)) _field = fields[0] ?? null;
  const apt = _field ? airportOf(_field) : null;
  noteCenterline(apt, _field ? landingEnd(_field) : null);
  if (!_field) { root.replaceChildren(element('div', 'ap-none', 'NO FIELD HELD'), theaterLine(null)); return; }
  const redraw = () => draw(root);
  const ui = (id) => ({ open: _open.has(id), onToggle: (x) => { if (!_open.delete(x)) _open.add(x); redraw(); } });
  root.replaceChildren(...[
    fields.length > 1 ? tabs(fields, redraw) : null,
    header(_field, apt),
    runwaySection(_field, ui('rwy')),
    weatherSection(_field, ui('wx')),
    atisSection(_field, ui('atis')),
    theaterLine(apt),
  ].filter(Boolean));
}

const typingIn = (root) => { const at = windowOf(root).document.activeElement; return at?.tagName === 'INPUT' && root.contains(at); };

export function initAirportPanel() {
  const root = document.getElementById('airport-panel');
  if (!root) return null;
  let held = false;
  const redraw = () => {
    if (typingIn(root)) {
      if (fieldsHeld().includes(_field)) { held = true; return; }
      dropTypedAtis(_field);
    }
    held = false;
    draw(root);
  };
  root.addEventListener('focusout', () => { if (held) setTimeout(redraw); });
  onEfspChanged(['flights', 'snapshot', 'airport'], redraw, { order: ORDER.PANEL });
  redraw();
  return { onShow: redraw };
}
