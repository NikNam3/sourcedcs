'use strict';

// The field that opens under a key of a ship's panel: a value to type, and the usual ones to press. In the strips' popup.

import { closePopup, openPopup } from '../flight/popup.js';
import { element } from '../flight/element.js';

/** Where an element stands now, for a field that opens later: the panel may have drawn itself anew by then. */
export function placeOfKey(element) {
  const box = element.getBoundingClientRect(), { ownerDocument } = element;
  return { ownerDocument, getBoundingClientRect: () => box };
}

/**
 * @param {HTMLElement|object} anchor or placeOfKey's
 * @param {{ label?: string, choices?: { text: string, value: any, off?: boolean, on?: boolean }[], read?: (typed: string) => any, typed?: string, pick: (value) => void }} o
 *   `read` makes a field: what was typed as a value, null when it is none; `typed` stands in it at first
 */
export function askValue(anchor, { label = '', choices = [], read = null, typed = '', pick }) {
  const take = (value) => { closePopup(); pick(value); };
  const input = read && element('input', 'ship-ask');
  if (input) {
    input.setAttribute('aria-label', label);
    input.value = typed;
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const value = read(input.value.trim().toUpperCase());
      if (value === null) input.classList.add('bad'); else take(value);
    });
  }
  const buttons = choices.map(({ text, value, off, on }) => {
    const button = element('button', `ship-choice${on ? ' on' : ''}`, String(text));
    button.disabled = Boolean(off);
    button.addEventListener('click', () => take(value));
    return button;
  });
  openPopup(anchor, [...(input ? [input] : []), ...buttons]);
  (input ?? buttons.find(b => !b.disabled))?.focus();
}
