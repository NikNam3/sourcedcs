'use strict';

// The airport panel's WEATHER section (V26-PLAN-4A step 9, docs/adr/0187): the field's observation as crc-sync makes it
// from the mission's weather (weather-text.js), or why there is none, in amber.

import { observationOf, weatherReason } from './airport-state.js';
import { airportSection, detailLines } from './section.js';
import { reasonText, weatherDetail, weatherLine } from './weather-text.js';

/** @param {string} field the field's ICAO @param {{ open: boolean, onToggle }} ui */
export function weatherSection(field, ui) {
  const o = observationOf(field);
  if (!o) {
    const reason = weatherReason();
    const why = reason === null ? 'no answer from crc-sync' : reason === 'OK' ? 'the field is not in the mission' : reasonText(reason);
    return airportSection('wx', 'WEATHER', { ...ui, value: 'NOT AVAILABLE', extra: why, tone: 'attn' });
  }
  const line = weatherLine(o);
  return airportSection('wx', 'WEATHER', { ...ui, ...line, detail: () => [detailLines([...weatherDetail(o), 'from the mission weather'])] });
}
