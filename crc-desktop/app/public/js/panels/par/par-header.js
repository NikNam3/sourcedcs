'use strict';

// The PAR panel's header (crc-sync docs/adr/0190, V26-PLAN-PAR §4.7): the approach dropdown with the count of flights on the
// others, the flight chips when more than one flight is worked, then the values row `TDZE 238 · TCH 50 · DH 200 · GPA 3.00 · DA 438 · CRS 049`.
//
// A value is grey; one the PAR controller set has a dotted underline, its file value in the tooltip (never amber: a set
// value is not a problem). A click on a value opens a small field; Enter sends `<word> <typed>` as a flight-entry on the
// runway end (an empty field sends the clear word, the file's value back); Esc or a click elsewhere cancels; a refusal
// stays under the field in grey. The words come with the frame (crc-sync src/par/approach.js): this file quotes none, and
// checks nothing the server checks. A value is editable only when the place's field description lets one of this
// session's hats write `parApproach` (the server's options, `writable`); else its reason is the tooltip.

import { isActiveElement } from '../../windows.js';
import { createStationSelect } from '../station-select.js';
import { valuesOf } from './par-model.js';

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const hdg = (d) => (fin(d) ? String(Math.round(d) % 360 || 360).padStart(3, '0') : '—');

/** A value as the header writes it: the angle to two places, feet whole; '—' for none. */
export function valueText(key, v) {
  if (!fin(v)) return '—';
  return key === 'gpaDeg' ? v.toFixed(2) : String(Math.round(v));
}

/** `05 LTAG`: an approach's runway end and field, in the dropdown and in the panel's tab. */
export const approachName = (a) => `${a.id.startsWith(`${a.field}/`) ? a.id.slice(a.field.length + 1) : a.id} ${a.field}`;

const flightsAt = (a, nameOf) => (a.flights ?? []).map(f => nameOf(f.flightId) || f.flightId);

/** The dropdown's approaches: `05 LTAG`, one not shown with its flights `05 LTAG VIPER11`, the one in use marked. */
export function approachOptions(approaches, shownId, nameOf = () => '') {
  return (approaches ?? []).map(a => ({
    id: a.id, text: [approachName(a), ...(a.id === shownId ? [] : flightsAt(a, nameOf)), ...(a.inUse === true ? ['· IN USE'] : [])].join(' '),
  }));
}

/** The flights on the approaches this panel does not show: `05 LTAG VIPER11` each. */
export const flightsElsewhere = (approaches, shownId, nameOf = () => '') =>
  (approaches ?? []).filter(a => a.id !== shownId).flatMap(a => flightsAt(a, nameOf).map(name => `${approachName(a)} ${name}`));

/** The flight chips, only with more than one worked flight: `[{ flightId, text, shown }]`. */
export function flightChips(approach, shownId, nameOf) {
  const list = approach?.flights ?? [];
  return list.length < 2 ? [] : list.map(f => ({ flightId: f.flightId, text: nameOf(f.flightId) || f.flightId, shown: f.flightId === shownId }));
}

/**
 * The values row's cells. `editor` is `{ hat, reason }` (the session's hat that may write the values, or none and why).
 * @returns {{ key, word, clearWord, text, set, title, editable }[]} then DA and CRS, which are shown, never typed
 */
export function valueCells(approach, editor = { hat: null, reason: '' }) {
  const cells = (approach?.values ?? []).map(v => ({
    key: v.key, word: v.word, clearWord: v.clearWord, text: valueText(v.key, v.value), set: v.set === true,
    title: [v.set ? `file ${valueText(v.key, v.default)}` : '', editor.hat ? '' : editor.reason].filter(Boolean).join(' · '),
    editable: Boolean(editor.hat),
  }));
  return cells;
}

/** DA (TDZE + DH, the server's) and the magnetic course, as the header shows them. */
export function fixedCells(approach) {
  return [
    { key: 'da', label: 'DA', text: fin(approach?.daFt) ? String(Math.round(approach.daFt)) : '—' },
    { key: 'crs', label: 'CRS', text: hdg(approach?.courseMagneticDeg) },
  ];
}

/** The entry an edit sends: `<word> <typed>`, or the clear word for an empty field. */
export function entryText(cell, typed) {
  const t = String(typed ?? '').trim();
  return t ? `${cell.word} ${t}` : cell.clearWord;
}

/** The hat of this session that may write the place's PAR values, or none with the first reason (the server's options). */
export function valueEditor(placeId, hats, optionsAt) {
  let reason = '';
  for (const hat of hats) {
    const d = optionsAt(placeId, hat)?.parApproach;
    if (d?.writable === true) return { hat, reason: '' };
    if (!reason && d?.reason) reason = d.reason;
  }
  return { hat: null, reason };
}

// ── The DOM ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const _typing = new WeakMap(); // root -> { approachId, key, refusal, typed? } while a value is being typed in that header
const _said = new WeakMap(); // root -> what its header says: a press must find the same element at its release

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
}

const _tops = new WeakMap(); // root -> its dropdown's row, which stays, and what is drawn anew below it

function topOf(root) {
  if (_tops.has(root)) return _tops.get(root);
  const row = el('div', 'par-station'), elsewhere = el('span', 'par-elsewhere'), below = el('div', 'par-below');
  const top = { on: null, row, elsewhere, below, select: createStationSelect({ label: 'Approach', onPick: (id) => top.on.pickApproach(id) }) };
  row.append(top.select.element, elsewhere);
  root.replaceChildren(row, below);
  _tops.set(root, top);
  return top;
}

function drawTop(root, m, on) {
  const top = topOf(root), others = flightsElsewhere(m.approaches, m.approach?.id, m.nameOf);
  top.on = on;
  top.select.update(approachOptions(m.approaches, m.approach?.id, m.nameOf), m.approach?.id ?? null);
  top.elsewhere.textContent = others.length ? `+${others.length}` : '';
  top.elsewhere.title = others.join('\n');
  top.row.hidden = m.approaches.length < 2;
  return top;
}

function chip(text, pressed, onClick) {
  const b = el('button', 'par-chip', text);
  b.type = 'button';
  b.setAttribute('aria-pressed', String(pressed));
  b.addEventListener('click', onClick);
  return b;
}

function editField(cell, approach, on) {
  const { root } = on, editing = _typing.get(root);
  const box = el('span', 'par-edit');
  const input = el('input', 'par-input');
  input.type = 'text';
  input.size = 6;
  input.value = editing.typed ?? (cell.text === '—' ? '' : cell.text);
  input.dataset.parInput = cell.key;
  input.setAttribute('aria-label', cell.word);
  const refusal = el('span', 'par-refusal', editing.refusal || '');
  input.addEventListener('keydown', async (e) => {
    e.stopPropagation(); // the app's shortcuts must not see the typing
    if (e.key === 'Escape') { e.preventDefault(); _typing.delete(root); on.redraw(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const ack = await on.send(on.editor.hat, approach.id, entryText(cell, input.value));
    const now = _typing.get(root);
    if (now?.key !== cell.key) return;
    if (ack?.ok) _typing.delete(root);
    else Object.assign(now, { refusal: on.refusalText(ack), typed: input.value });
    on.redraw();
  });
  input.addEventListener('blur', () => setTimeout(() => {
    if (_typing.get(root)?.key === cell.key && !isActiveElement(input)) { _typing.delete(root); on.redraw(); }
  }, 0));
  box.append(input, refusal);
  setTimeout(() => { input.focus(); input.select(); }, 0);
  return box;
}

/**
 * Draws the header, and only when it says something new: the panel redraws several times a second, and a chip or value
 * replaced between the press and the release loses the click.
 * @param {HTMLElement} root
 * @param {object} m { approaches, approach, flight, nameOf, editor }
 * @param {object} on { pickApproach(id), pickFlight(id), send(hat, placeId, text) => Promise<ack>, refusalText(ack), redraw(), editor }
 */
export function renderHeader(root, m, on) {
  const typed = _typing.get(root);
  if (typed && (!m.approach || typed.approachId !== m.approach.id || !m.editor.hat)) _typing.delete(root);
  const editing = _typing.get(root);
  const { below } = drawTop(root, m, on);
  const flightsShown = flightChips(m.approach, m.flight?.flightId, m.nameOf);
  const cells = valueCells(m.approach, m.editor);
  const fixed = fixedCells(m.approach);
  const says = editing ? null : JSON.stringify([m.approach?.id, m.editor.hat, flightsShown, cells, fixed]);
  if (says !== null && _said.get(root) === says) return valuesOf(m.approach);
  _said.set(root, says);
  const flights = el('div', 'par-chips');
  for (const c of flightsShown) flights.append(chip(c.text, c.shown, () => on.pickFlight(c.flightId)));
  const values = el('div', 'par-values');
  for (const c of cells) {
    const item = el('span', 'par-value-item');
    item.append(el('span', 'par-k', c.word));
    if (editing?.key === c.key) {
      item.append(editField(c, m.approach, { ...on, root, editor: m.editor }));
    } else {
      const v = el('span', `par-v par-value${c.set ? ' par-set' : ''}`, c.text);
      v.dataset.parValue = c.key;
      v.dataset.editable = c.editable ? '1' : '';
      if (c.title) v.title = c.title;
      if (c.editable) v.addEventListener('click', () => { _typing.set(root, { approachId: m.approach.id, key: c.key, refusal: '' }); on.redraw(); });
      item.append(v);
    }
    values.append(item);
  }
  for (const c of fixed) {
    const item = el('span', 'par-value-item');
    item.append(el('span', 'par-k', c.label), el('span', 'par-v', c.text));
    item.dataset.parFixed = c.key;
    values.append(item);
  }
  flights.hidden = flights.childElementCount === 0;
  below.replaceChildren(flights, values);
  return valuesOf(m.approach);
}

/** The approach a value is being typed for in this header, or null: its panel stays on it and leaves the header alone between frames. */
export const parEditedApproach = (root) => _typing.get(root)?.approachId ?? null;
