'use strict';

// The one row that stands for the radios of many Positions (fold-rows.js): it opens to the single rows. Closed, it hides
// no state of a radio inside: RX and TX light on it for any of them, with the names and frequencies of those receiving;
// the PTT target, a problem, and muted or receive-only radios are said on it.

import { el } from './radio-dom.js';
import { foldToggle } from './fold-toggle.js';
import { radioFrequencyText } from './radio-panel-model.js';

const nameOf = (r) => `${r.label} ${radioFrequencyText(r)}`;

/**
 * @param {{ fold, radios, positions }} row
 * @param {{ open: boolean, muted: number, targetId: string|null, onToggle: () => void }} ctx  `targetId`: the radio PTT
 *   transmits on; a linked one's mark is on its group's header, so only an unlinked one is said here
 */
export function buildFoldRow({ fold, radios, positions }, { open, muted, targetId, onToggle }) {
  const row = el('div', 'radio-row radio-fold', null, { dataset: { radioIds: radios.map(r => r.id).join(' ') } });
  const receiveOnly = radios.filter(r => r.receiveOnly).length;
  if (receiveOnly === radios.length) row.classList.add('radio-row-rxonly');
  const label = el('span', 'radio-label radio-fold-label', `${fold.label} · ${positions}`, { title: radios.map(nameOf).join('\n') });
  label.addEventListener('click', onToggle);
  const target = open ? null : radios.find(r => r.id === targetId && !r.groupId);
  row.append(foldToggle({ open, label: fold.label, onToggle }), label,
    el('span', 'radio-fold-target', target ? `● ${target.label}` : '', { title: target ? `PTT transmits on ${nameOf(target)}` : null }),
    el('span', 'radio-rx', 'RX'), el('span', 'radio-tx', 'TX'));
  if (!open) row.append(el('span', 'radio-fold-heard'));
  const conflicts = [...new Set(radios.map(r => r.conflict).filter(Boolean))];
  if (conflicts.length || muted || receiveOnly) {
    const notes = el('div', 'radio-row-notes');
    if (muted) notes.append(el('span', 'radio-note', `${muted} MUTED`));
    if (receiveOnly) notes.append(el('span', 'radio-note', receiveOnly === radios.length ? 'RX ONLY (Observer)' : `${receiveOnly} RX ONLY (Observer)`));
    notes.append(...conflicts.map(text => el('span', 'radio-note radio-conflict', text)));
    row.append(notes);
  }
  return row;
}

/** Names the radios receiving now on a closed fold's row, in place. `heard`: those of the row's radios. */
export function paintFoldHeard(row, heard) {
  const cell = row.querySelector('.radio-fold-heard');
  if (!cell) return;
  const text = heard.map(nameOf).join(', ');
  if (cell.textContent === text) return;
  cell.textContent = text;
  cell.title = text;
}
