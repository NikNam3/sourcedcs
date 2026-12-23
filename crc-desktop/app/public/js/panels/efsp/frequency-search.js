'use strict';
import { frequencyRowKey, frequencyRowWho, frequencyText } from './frequency-state.js';

// FIND in the FREQUENCIES panel: which rows the typed words leave. Every word must be somewhere in the row: its Facility,
// owner, service, the Positions that work it, or its frequency (`ltag twr`, `s7l`, `257.8`). Pure.

const wordsOf = (text) => text.trim().toUpperCase().split(/\s+/).filter(Boolean);

/** Is anything typed? */
export const isSearching = (text) => wordsOf(text).length > 0;

/** @param {Array<{ facilityId: string|null, owners: Array<{ owner: string, rows: object[] }> }>} sections those without a match left out */
export function matchingSections(sections, text) {
  const words = wordsOf(text);
  if (words.length === 0) return sections;
  const has = (s, r) => {
    const row = [s.facilityId ?? 'OTHER', frequencyRowKey(r), frequencyRowWho(r), frequencyText(r.mhz)].join(' ').toUpperCase();
    return words.every(w => row.includes(w));
  };
  return sections
    .map(s => ({ ...s, owners: s.owners.map(g => ({ ...g, rows: g.rows.filter(r => has(s, r)) })).filter(g => g.rows.length > 0) }))
    .filter(s => s.owners.length > 0);
}
