'use strict';

// The `+` popup: a strip made by hand (STATE-MODEL-PLAN-S3 Task 10; H281). A callsign and a type; the rules; on the
// ground or airborne, as the topology says a strip of that Position starts. With several hats that may make one: the
// selected strip's, else the one the controller signed on at (not one taken over); when neither says, they pick. The new strip is selected when it arrives.

import { getSignedOnPositions } from '../efsp/signed-on-state.js';
import { mayCreate, startsAirborne } from '../efsp/facility-topology.js';
import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { focusCommandLine } from './command-line-view.js';
import { element } from './element.js';
import { flightHats, flightRecords, sectionAt } from './flight-store.js';
import { sendCreate } from './flight-ws.js';
import { closePopup, openPopup } from './popup.js';
import { segmentRow, textField } from './popup-parts.js';
import { refusalWords } from './refusal-words.js';
import { selectStrip, selectedStrip } from './selection.js';

const RULES = [['VFR', 'VFR'], ['IFR', 'IFR']];
const WHERE = [[false, 'ground'], [true, 'airborne']];

let _awaited = null; // { callsign, hat }: made, its frame not here yet

function selectAwaited() {
  if (!_awaited) return;
  const { callsign, hat } = _awaited;
  const record = flightRecords().find(r => r.callsign === callsign);
  if (!record || !sectionAt(record.id, hat)) return;
  _awaited = null;
  selectStrip(record.id, hat);
}
onEfspChanged('flights', selectAwaited, { order: ORDER.RESOLVE });

/** The hat a new strip is for, or null when the controller has to say. */
function hatFor(hats) {
  const at = selectedStrip()?.hat;
  if (hats.includes(at)) return at;
  const own = hats.length > 1 ? hats.filter(h => getSignedOnPositions().includes(h)) : hats;
  return own.length === 1 ? own[0] : null;
}

/** @param {HTMLElement} anchor */
export function openNewStrip(anchor) {
  const hats = flightHats().filter(mayCreate);
  const spec = { hat: hatFor(hats), rules: RULES[0][0] };
  spec.airborne = spec.hat !== null && startsAirborne(spec.hat);
  const said = element('div', 'strips-refusal');
  const choices = element('div', 'strips-choices');

  async function commit() {
    const [callsign, type] = field.value.trim().toUpperCase().split(/\s+/);
    if (!callsign) return;
    const { hat, rules, airborne } = spec;
    if (hat === null) { said.textContent = 'which Position?'; return; }
    const ack = await sendCreate(hat, { callsign, rules, airborne, ...(type ? { aircraft: { type } } : {}) });
    if (!ack.ok) { said.textContent = refusalWords(ack.refusal); return; }
    closePopup(own);
    _awaited = { callsign, hat };
    selectAwaited();
  }

  const set = (key) => (value) => { spec[key] = value; field.focus(); };
  function drawChoices() {
    const byHat = hats.length > 1 ? [segmentRow(hats.map(h => [h, h]), spec.hat, (hat) => { set('hat')(hat); spec.airborne = startsAirborne(hat); drawChoices(); })] : [];
    choices.replaceChildren(...byHat, segmentRow(RULES, spec.rules, set('rules')), segmentRow(WHERE, spec.airborne, set('airborne')));
  }

  const field = textField('input', 'Callsign and type', '', commit);
  field.placeholder = 'CALLSIGN TYPE';
  field.addEventListener('input', () => { said.textContent = ''; });
  const go = element('button', 'strips-primary', 'Add');
  go.addEventListener('click', commit);
  drawChoices();
  const own = openPopup(anchor, [field, choices, go, said], { onClose: focusCommandLine });
  field.focus();
}
