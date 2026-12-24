'use strict';

// One field of a row, typed over: its text, the change it asks for, and the input element. What is valid is the server's to say. Pure
// but for the input. A field is `{ kind: 'block'|'start'|'end' }` or `{ kind: 'callsign', from }`; `from` null adds one.

import { isActiveElement } from '../../windows.js';

const LABELS = { block: 'Block', start: 'From', end: 'Until', callsign: 'Callsign' };

const plain = (text) => text.trim().toUpperCase().replace(/\s*[–-]\s*/g, '-');
export const sameField = (a, b) => a.kind === b.kind && a.from === b.from;
export const fieldLabel = (field) => LABELS[field.kind];
/** What the field reads in this row. */
export const fieldText = (row, field) => (field.kind === 'callsign' ? field.from ?? '' : row[field.kind]);

/**
 * The change a typed text asks for.
 * @param {object} row the row as it was when the field was opened, so another's change meanwhile is never sent back
 * @returns {object|null} the `change` of an airspace-change; null: it says the same, or nothing
 */
export function editOf(row, field, typed) {
  const text = plain(typed);
  if (text === plain(fieldText(row, field))) return null;
  const { bookingId } = row;
  if (field.kind === 'callsign' && bookingId === null) return { kind: 'entry', airspaceId: row.airspaceId, from: field.from, to: text || null };
  if (field.kind === 'callsign') return { kind: 'callsign', bookingId, from: field.from, to: text || null };
  return text ? { kind: field.kind, bookingId, text } : null;
}

/** A text field that Enter commits. @param {{ onEnter(), onEscape?(), onInput() }} on */
export function editInput(label, value, on) {
  const input = document.createElement('input');
  input.className = 'air-input';
  input.value = value;
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', label);
  input.addEventListener('input', on.onInput);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); on.onEnter(); }
    if (e.key === 'Escape' && on.onEscape) { e.preventDefault(); e.stopPropagation(); on.onEscape(); }
  });
  return input;
}

/** Does `put()`, which may move the input to a new row, and gives it its focus and caret back. */
export function keepingCaret(input, put) {
  const had = input !== null && isActiveElement(input);
  const [from, to] = had ? [input.selectionStart, input.selectionEnd] : [];
  put();
  if (!had || isActiveElement(input)) return;
  input.focus();
  input.setSelectionRange(from, to);
}
