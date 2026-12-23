'use strict';

// The one row that stands for the radios of many Positions (fold-rows.js): it opens to the single rows. RX and TX light on
// it for any of them, and a problem inside it, or a muted radio, is said on it.

import { el } from './radio-dom.js';

/** @param {{ fold, radios, positions }} row @param {{ open: boolean, muted: number, onToggle: () => void }} ctx */
export function buildFoldRow({ fold, radios, positions }, { open, muted, onToggle }) {
  const row = el('div', 'radio-row radio-fold', null, { dataset: { radioIds: radios.map(r => r.id).join(' ') } });
  if (radios.every(r => r.receiveOnly)) row.classList.add('radio-row-rxonly');
  const toggle = el('button', 'radio-fold-toggle', open ? '▾' : '▸', { type: 'button' });
  toggle.addEventListener('click', onToggle);
  row.append(toggle, el('span', 'radio-label', `${fold.label} · ${positions}`), el('span', 'radio-freq'), el('span', 'radio-band'), el('span', 'radio-mod radio-mod-fixed'),
    el('span', 'radio-rx', 'RX'), el('span', 'radio-tx', 'TX'));
  const conflicts = [...new Set(radios.map(r => r.conflict).filter(Boolean))];
  if (conflicts.length || muted) {
    const notes = el('div', 'radio-row-notes');
    if (muted) notes.append(el('span', 'radio-note', `${muted} MUTED`));
    notes.append(...conflicts.map(text => el('span', 'radio-note radio-conflict', text)));
    row.append(notes);
  }
  return row;
}
