'use strict';

// The airport panel's ATIS section (V26-PLAN-4A step 9, docs/adr/0187): crc-sync makes and transmits the field's ATIS
// itself, so the controller only reads it here: the letter, its observation time, on the air or why not, and the
// frequencies. Open: the whole broadcast as spoken, and the field's two ATIS frequency records (UHF, optional VHF),
// which these inputs set in the SOT (`aptAtisFrequencySet`, atis-freqs.js). Off the air is amber, except when nobody
// works the field's Facility (the ATIS is that Facility's broadcast: off is normal then).
// The inputs are made once per field and kept, so a redraw never takes away what the controller is typing.

import { sendToSync } from '../../sync.js';
import { refusalSentence } from '../efsp/panel/refusal.js';
import { element } from '../flight/element.js';
import { flightPlaces } from '../flight/flight-store.js';
import { atisOffReason } from './airport-state.js';
import { atisFreqProblem, atisFrequencySetMessage, atisInputText, atisRecordOf, atisRecordsMark } from './atis-freqs.js';
import { airportSection } from './section.js';
import { reasonText } from './weather-text.js';

const QUIET_REASONS = ['NOT_STAFFED'];
const _inputs = new Map(); // field -> { UHF, VHF } input elements
const _sends = new Map(); // requestId -> { input, band }
const _refused = new WeakMap(); // input -> crc-sync's refusal, kept until the controller types in it again

const zulu = (ms) => { const d = new Date(ms); return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}Z`; };

/** Grey when fine; amber with the reason as its title when wrong or refused; greyed when the records are not OK. */
function markInput(input, band) {
  const problem = _refused.get(input) || atisFreqProblem(input.value, band);
  const mark = atisRecordsMark();
  input.placeholder = mark?.placeholder ?? (band === 'UHF' ? '251.000' : 'optional');
  input.classList.toggle('stale', mark != null);
  input.classList.toggle('bad', problem != null);
  input.title = problem || (mark ? mark.title : '');
}

function inputsOf(field) {
  if (_inputs.has(field)) return _inputs.get(field);
  const make = (band) => {
    const input = element('input', 'ap-freq');
    input.type = 'text';
    input.maxLength = 10;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', `${field} ATIS ${band}`);
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('input', () => { _refused.delete(input); markInput(input, band); });
    input.addEventListener('change', () => {
      const msg = atisFrequencySetMessage(field, band, input.value, crypto.randomUUID());
      if (!msg) return;
      _sends.set(msg.requestId, { input, band });
      sendToSync(msg);
    });
    return input;
  };
  const inputs = { UHF: make('UHF'), VHF: make('VHF') };
  _inputs.set(field, inputs);
  return inputs;
}

/** app.js's 'apt-atis-frequency-ack': a refusal marks its input; the value itself comes with the next airport-state. */
export function applyAptAtisFrequencyAck(msg) {
  const sent = msg && _sends.get(msg.requestId);
  if (!sent) return;
  _sends.delete(msg.requestId);
  if (msg.ok) _refused.delete(sent.input); else _refused.set(sent.input, refusalSentence(msg.reason, msg.detail));
  markInput(sent.input, sent.band);
}

function frequencyRows(field) {
  const record = atisRecordOf(field);
  const inputs = inputsOf(field);
  const rows = element('div', 'ap-freqs');
  for (const band of ['UHF', 'VHF']) {
    const input = inputs[band];
    if (document.activeElement !== input) input.value = atisInputText(band === 'UHF' ? record.uhf : record.vhf);
    markInput(input, band);
    const label = element('label', 'ap-freq-row');
    label.append(element('span', 'ap-t', band), input);
    rows.append(label);
  }
  return rows;
}

/** @param {string} field the field's ICAO @param {{ open: boolean, onToggle }} ui */
export function atisSection(field, ui) {
  const fact = flightPlaces().find(p => p.id === field)?.facts.atis ?? null;
  const off = atisOffReason(field);
  const onAir = !!fact && fact.state === 'ON_AIR' && off === null;
  const { uhf, vhf } = atisRecordOf(field);
  const letter = fact?.values.letter;
  return airportSection('atis', 'ATIS', {
    ...ui,
    value: onAir ? `${letter} ${zulu(fact.values.observedAt)} · on air` : `OFF AIR${off ? ` · ${reasonText(off)}` : ''}`,
    extra: [uhf, vhf].filter(Number.isFinite).map(atisInputText).join(' / '),
    tone: onAir || QUIET_REASONS.includes(off) ? '' : 'attn',
    detail: () => [
      ...(onAir ? [element('div', 'ap-pre', fact.values.text)] : []),
      frequencyRows(field),
    ],
  });
}
