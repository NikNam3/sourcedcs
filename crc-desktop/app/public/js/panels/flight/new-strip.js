'use strict';

// The `+` popup: a strip made by hand (STATE-MODEL-PLAN-S3 Task 10; H281). A callsign and a type; the rules; on the
// ground or airborne, as the topology says a strip of that Position starts. With several hats that may make one,
// agency-pick.js says as which. The new strip is selected when it arrives.

import { mayCreate, startsAirborne } from '../efsp/facility-topology.js';
import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { createAgencyPick } from './agency-pick.js';
import { focusCommandLine } from './command-line-view.js';
import { element } from './element.js';
import { flightHats, flightRecords } from './flight-store.js';
import { sendCreate } from './flight-ws.js';
import { closePopup, openPopup } from './popup.js';
import { segmentRow, textField } from './popup-parts.js';
import { refusalWords } from './refusal-words.js';
import { selectStrip } from './selection.js';
import { hatInBay } from './strip-bays.js';

const RULES = [['VFR', 'VFR'], ['IFR', 'IFR']];
const WHERE = [[false, 'ground'], [true, 'airborne']];

let _awaited = null; // { callsign, hat }: made, its frame not here yet

function selectAwaited() {
  if (!_awaited) return;
  const { callsign, hat } = _awaited;
  const record = flightRecords().find(r => r.callsign === callsign);
  const at = record ? hatInBay(record.id, hat) : null;
  if (at === null) return;
  _awaited = null;
  selectStrip(record.id, at);
}
onEfspChanged('flights', selectAwaited, { order: ORDER.RESOLVE });

/** @param {HTMLElement} anchor */
export function openNewStrip(anchor) {
  const hats = () => flightHats().filter(mayCreate);
  const agency = createAgencyPick(hats, { changed: () => { said.textContent = ''; startWhere(); drawChoices(); }, picked: () => field.focus() });
  const spec = { rules: RULES[0][0], airborne: false };
  const startWhere = () => { const hat = agency.value(); spec.airborne = hat !== null && startsAirborne(hat); };
  const said = element('div', 'strips-refusal');
  const choices = element('div', 'strips-choices');

  async function commit() {
    const [callsign, type] = field.value.trim().toUpperCase().split(/\s+/);
    if (!callsign) return;
    const { rules, airborne } = spec;
    const hat = agency.value();
    if (hat === null) { said.textContent = 'which Position?'; return; }
    const ack = await sendCreate(hat, { callsign, rules, airborne, ...(type ? { aircraft: { type } } : {}) });
    if (!ack.ok) { said.textContent = refusalWords(ack.refusal); return; }
    closePopup(own);
    _awaited = { callsign, hat };
    selectAwaited();
  }

  const set = (key) => (value) => { spec[key] = value; field.focus(); };
  function drawChoices() {
    choices.replaceChildren(segmentRow(RULES, spec.rules, set('rules')), segmentRow(WHERE, spec.airborne, set('airborne')));
    go.textContent = `Add${agency.suffix()}`;
  }

  const field = textField('input', 'Callsign and type', '', commit);
  field.placeholder = 'CALLSIGN TYPE';
  field.addEventListener('input', () => { said.textContent = ''; });
  const go = element('button', 'strips-primary');
  go.addEventListener('click', commit);
  startWhere();
  drawChoices();
  const own = openPopup(anchor, [field, agency.node, choices, go, said],
    { onClose: focusCommandLine, stays: () => hats().length > 0, redraw: agency.refresh });
  field.focus();
}
