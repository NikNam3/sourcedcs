'use strict';

// The pieces the strip popups are made of (STATE-MODEL-PLAN-S3 Task 10).

import { element } from './element.js';
import { wordNote } from './word-notes.js';

/** A line that can be chosen: what it does, and what one types for it. */
export function choiceButton(label, hint, onPick) {
  const button = element('button', 'strips-choice', label);
  if (hint) button.append(element('i', '', hint));
  button.addEventListener('click', onPick);
  return button;
}

/** The valid words as chips. @param {{ text: string, open: boolean }[]} words @param {(word) => void} onPick */
export function wordChips(words, onPick) {
  return words.map(w => {
    const chip = element('button', 'strips-chip', w.open ? `${w.text.trim()} …` : w.text, wordNote(w.text, w));
    chip.addEventListener('click', () => onPick(w));
    return chip;
  });
}

/** A text field; Enter commits it, nothing else does. */
export function textField(tag, label, value, onEnter) {
  const field = element(tag, 'strips-input');
  field.value = value;
  field.spellcheck = false;
  field.autocomplete = 'off';
  field.setAttribute('aria-label', label);
  field.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    onEnter(field.value);
  });
  return field;
}

/** One of several, as a row of buttons. @param {[value, label, title?][]} options */
export function segmentRow(options, value, onPick) {
  const row = element('div', 'strips-segment');
  const buttons = options.map(([v, label, title]) => {
    const b = element('button', v === value ? 'is-on' : '', label, title);
    b.addEventListener('click', () => { for (const x of buttons) x.className = x === b ? 'is-on' : ''; onPick(v); });
    return b;
  });
  row.append(...buttons);
  return row;
}
