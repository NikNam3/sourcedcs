'use strict';

// The airport panel's ATIS section (V26-PLAN-4A step 9, docs/adr/0189): crc-sync makes and transmits the field's ATIS itself, so the controller
// only reads it here: the letter, its observation time, on the air or why not, and the frequencies (set in the FREQUENCIES panel). Open: the whole
// broadcast as spoken. Off the air is amber: it runs staffed or not, so off always has a reason to fix.

import { element } from '../flight/element.js';
import { flightPlaces } from '../flight/flight-store.js';
import { atisOffReason } from './airport-state.js';
import { atisFrequencyText } from './atis-freqs.js';
import { airportSection } from './section.js';
import { reasonText } from './weather-text.js';

const zulu = (ms) => { const d = new Date(ms); return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}Z`; };

/** @param {string} field the field's ICAO @param {{ open: boolean, onToggle }} ui */
export function atisSection(field, ui) {
  const fact = flightPlaces().find(p => p.id === field)?.facts.atis ?? null;
  const off = atisOffReason(field);
  const onAir = !!fact && fact.state === 'ON_AIR' && off === null;
  return airportSection('atis', 'ATIS', {
    ...ui,
    value: onAir ? `${fact.values.letter} ${zulu(fact.values.observedAt)} · on air` : `OFF AIR${off ? ` · ${reasonText(off)}` : ''}`,
    extra: atisFrequencyText(field),
    tone: onAir ? '' : 'attn',
    detail: () => (onAir ? [element('div', 'ap-pre', fact.values.text)] : []),
  });
}
