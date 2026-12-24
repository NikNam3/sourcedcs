'use strict';

// The AIRSPACE panel (docs/wip/DES-AIRSPACE.md §3.7): the rows as the server ordered them. One field is typed in at a time, and a change
// shows when the server has answered. A row is drawn again only when it changed, so nothing moves under the pointer.

import { everyDocument } from '../../windows.js';
import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { element } from '../flight/element.js';
import { refusalWords } from '../flight/refusal-words.js';
import { airspaceRows, airspaceState, areaNamed } from './airspace-store.js';
import { sendAirspaceChange } from './airspace-ws.js';
import { bookableAreas, openBookArea } from './book-area.js';
import { editInput, editOf, fieldLabel, fieldText, keepingCaret } from './field-edit.js';
import { rowElement } from './row-view.js';

/** @param {HTMLElement} host */
export function initAirspacePanel(host) {
  const head = element('div', 'air-head');
  const list = element('div', 'air-list');
  host.replaceChildren(head, list);

  let edit = null;                 // { key, row, field, input }: the field being typed in, and its row as it was when opened
  let said = null;                 // { key, text }: the last refusal, under its row
  const underWay = new Set();      // keys of the rows whose change has no answer yet
  const nothing = { noData: element('div', 'air-none', 'NO AIRSPACE DATA'), noRows: element('div', 'air-none', 'NONE HOT OR BOOKED') };
  let drawn = new Map();           // key -> { from, el }: what each row was drawn from

  /** @param {object} [typed] the edit the change came from */
  async function send(key, change, typed) {
    if (underWay.has(key)) return;
    underWay.add(key);
    const answer = await sendAirspaceChange(change);
    underWay.delete(key);
    if (!answer.ok) said = { key, text: refusalWords(answer.refusal) }; else if (edit === typed) edit = null;
    drawRows();
  }

  function close() { edit = null; said = null; drawRows(); }

  function commit() {
    const { key, row, field, input } = edit;
    const change = editOf(row, field, input.value);
    if (change) send(key, change, edit); else close();
  }

  const on = {
    edit(row, field) {
      said = null;
      const onInput = () => { if (said) { said = null; drawRows(); } };
      edit = { key: row.key, row, field, input: editInput(fieldLabel(field), fieldText(row, field), { onEnter: commit, onEscape: close, onInput }) };
      drawRows();
      edit.input.focus();
      edit.input.select();
    },
    turn(row) { said = null; send(row.key, { kind: row.hot ? 'cold' : 'hot', bookingId: row.bookingId }); },
  };

  function drawRow(row) {
    const now = { edit: edit?.key === row.key ? edit : null, said: said?.key === row.key ? said.text : '' };
    const from = JSON.stringify([row, areaNamed(row.airspaceId), now.edit?.field, now.said]);
    const before = drawn.get(row.key);
    const same = before?.from === from && before.input === now.edit?.input;
    return same ? before : { from, input: now.edit?.input, el: rowElement(row, areaNamed(row.airspaceId), now, on) };
  }

  function putRows() {
    drawn = new Map(airspaceRows().map(r => [r.key, drawRow(r)]));
    const els = [...drawn.values()].map(d => d.el);
    if (els.length === 0 && airspaceState()) els.push(nothing[airspaceState() === 'NONE' ? 'noData' : 'noRows']);
    if (els.length !== list.children.length || els.some((el, i) => el !== list.children[i])) list.replaceChildren(...els);
  }

  function drawRows() {
    if (edit && !airspaceRows().some(r => r.key === edit.key && r.mayChange)) edit = null;
    keepingCaret(edit?.input ?? null, putRows);
  }

  function drawHead() {
    const parts = airspaceState() === 'OLD' ? [element('span', 'air-old', 'OLD', 'The airspace data is not being renewed')] : [];
    if (bookableAreas().length > 0) {
      const add = element('button', 'air-plus', '+', 'Another area');
      add.addEventListener('click', () => openBookArea(add));
      parts.push(add);
    }
    head.replaceChildren(...parts);
  }

  const draw = () => { drawHead(); drawRows(); };
  // Before the click itself: a press elsewhere gives the field up, then does what it does.
  everyDocument.addEventListener('click', (e) => { if (edit && e.target !== edit.input) close(); }, true);
  onEfspChanged(['airspace', 'snapshot'], draw, { order: ORDER.PANEL });
  draw();
  return { onShow: draw };
}
