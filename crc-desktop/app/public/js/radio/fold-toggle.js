'use strict';

// The arrow that opens and closes a fold: a Facility's radios (fold-row.js) and a Facility's frequencies
// (panels/efsp/frequency-panel.js).

import { el } from './radio-dom.js';

/** @param {{ open: boolean, label: string, onToggle: () => void }} o  `label`: whose fold, for the tooltip */
export function foldToggle({ open, label, onToggle }) {
  const b = el('button', 'radio-fold-toggle', open ? '▾' : '▸', { type: 'button', title: `${open ? 'Fold' : 'Open'} ${label}`, 'aria-expanded': String(open) });
  b.addEventListener('click', onToggle);
  return b;
}
