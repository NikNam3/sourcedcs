'use strict';

// A flight list on its map: the title bar, the header and one line per flight. A value that this controller may change is a button and opens the popup
// the contact's label has for it; the callsign answers as the contact does. While the pointer is over the list its order holds, so no line moves
// away under a click. Drawn in place: a button that is being pressed stays the same button.

import { stepShared } from '../maps/map-settings.js';
import { pressContact } from '../maps/contact-press.js';
import { element } from '../panels/flight/element.js';
import { editFlightValue, mayEditFlight } from '../panels/flight/contact-values.js';
import { hatOf } from '../panels/flight/contact-facts.js';
import { selectedStrip, selectStrip } from '../panels/flight/selection.js';
import { grantRequest } from '../panels/flight/strip-actions.js';
import { rectIn } from '../windows.js';
import { FLIGHT_COLUMNS, EMPTY } from './flight-columns.js';
import { dragList, keep, kept, placeList } from './list-place.js';
import { openColumns, openLengths } from './table-menus.js';
import { columnTurned, gridOf, inOrder, sortedBy, tableState } from './table-state.js';

const GAP_PX = 6;
const LEFT_PX = 150; // beside the STARS lists

/** Changes what is not so already: writing the same text again would end a press. */
const say = (node, text) => { if (node.textContent !== text) node.textContent = text; };

function barButton(text, title, onClick) {
  const button = element('button', 'flight-list-key', text, title);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

/**
 * @param {object} view the map (maps/views.js) @param {string} key its switch (map-types.js) and what it is kept as
 * @param {{ title: string, columns: string[], off: string[], sort: string, has: Function }} spec flight-lists.js's
 * @param {() => { rows: object[], fields: string[] }} read the map's rows as they are now (flight-rows.js)
 * @returns {{ refresh: () => void }}
 */
export function mountFlightTable(view, key, spec, read) {
  const box = element('div', 'scope-list flight-list');
  box.dataset.list = key;
  const bar = element('div', 'flight-list-bar'), headings = element('div', 'flight-list-head'), body = element('div', 'flight-list-rows');
  let shown = []; // the rows as drawn
  let isOver = false;
  let columnsDrawn = '';

  const state = () => tableState(spec, kept(view, key));
  const change = (changes) => { keep(view, key, changes); refresh(); };
  const length = barButton('0', 'How many at most', () => openLengths(length, state().length, (n) => change({ length: n })));
  const fold = barButton('▲', 'Fold', () => change({ isFolded: !state().isFolded }));
  const columns = barButton('F', 'Columns', () => openColumns(columns, spec, () => state().shown, (k) => change(columnTurned(spec, state(), k))));
  bar.append(length, columns, element('span', 'flight-list-title', spec.title), fold, barButton('✕', 'Close', () => stepShared(view.type, key, 1)));
  box.append(bar, headings, body);

  /** Under the flight list before it, while nobody has moved it. */
  function place() {
    const before = box.previousElementSibling?.classList.contains('flight-list') && !box.previousElementSibling.hidden ? box.previousElementSibling : null;
    placeList(view, key, box, { x: before?.offsetLeft ?? LEFT_PX, y: before ? before.offsetTop + before.offsetHeight + GAP_PX : 8 });
  }
  dragList(view, key, box, bar, place);

  // ── Clicks ──
  function pressCallsign(row) {
    if (row.trackId) { pressContact(view, row.trackId); return; }
    if (row.offered) grantRequest(row.offered.to, row.offered);
    selectRow(row);
  }
  const selectRow = ({ record }) => { const hat = record && hatOf(record); if (hat) selectStrip(record.id, hat); };

  body.addEventListener('click', (e) => {
    const cell = e.target.closest('button');
    const row = cell && shown.find(r => r.id === cell.parentNode.dataset.id);
    if (!row) return;
    const { field } = FLIGHT_COLUMNS[cell.dataset.key];
    if (!field) { pressCallsign(row); return; }
    selectRow(row); // the words offered are the selected strip's
    editFlightValue(row.record, field(row), rectIn(cell, cell.getBoundingClientRect()), () => {});
  });
  headings.addEventListener('click', (e) => { const by = e.target.closest('button')?.dataset.key; if (by) { isOver = false; change(sortedBy(state(), by)); isOver = true; } });

  // ── The pointer: its order holds, and the contact of the line shows its label ──
  let pointed = null;
  function point(id) { if (id !== pointed) { pointed = id; view.pointAt(id); } }
  box.addEventListener('pointerenter', () => { isOver = true; });
  box.addEventListener('pointerleave', () => { isOver = false; point(null); refresh(); });
  body.addEventListener('pointermove', (e) => { const line = e.target.closest('.flight-list-row'); point(shown.find(r => r.id === line?.dataset.id)?.trackId ?? null); });

  // ── Drawing ──
  function drawHead({ shown: keys, sort, isDown }) {
    headings.style.gridTemplateColumns = gridOf(keys);
    headings.replaceChildren(...keys.map(k => {
      const button = element('button', k === sort ? 'is-sorted' : '', FLIGHT_COLUMNS[k].head, `${FLIGHT_COLUMNS[k].title}${k === sort ? (isDown ? ', down' : ', up') : ''}`);
      button.type = 'button';
      button.dataset.key = k;
      return button;
    }));
  }

  function newLine(keys) {
    const line = element('div', 'flight-list-row');
    line.style.gridTemplateColumns = gridOf(keys);
    line.append(...keys.map(k => {
      const cell = element(k === 'cs' || FLIGHT_COLUMNS[k].field ? 'button' : 'span', `flight-list-${k}`);
      if (cell.type) cell.type = 'button';
      cell.dataset.key = k;
      return cell;
    }));
    return line;
  }

  function drawLine(line, row, keys, selected) {
    line.dataset.id = row.id;
    line.classList.toggle('is-mine', row.isMine);
    line.classList.toggle('is-offered', row.offered !== null);
    line.classList.toggle('is-asked', row.isReleaseAsked);
    line.classList.toggle('is-selected', row.id === selected);
    line.classList.toggle('is-pointed', row.trackId !== null && view.label.id === row.trackId);
    keys.forEach((k, i) => {
      const cell = line.children[i], { field, text } = FLIGHT_COLUMNS[k];
      const name = field ? field(row) : null;
      const isOpen = name !== null && mayEditFlight(row.record, name);
      say(cell, text(row) || (isOpen ? EMPTY : ''));
      if (field) cell.disabled = !isOpen;
    });
  }

  function refresh() {
    box.hidden = !view.show[key];
    if (box.hidden) { point(null); return; }
    const now = state();
    const { rows, fields } = read();
    shown = inOrder(rows.filter(r => spec.has(r, fields)), now, isOver ? shown.map(r => r.id) : null);
    say(length, String(now.length)); say(fold, now.isFolded ? '▼' : '▲');
    headings.hidden = body.hidden = now.isFolded || shown.length === 0;
    const as = JSON.stringify([now.shown, now.sort, now.isDown]);
    if (as !== columnsDrawn) { columnsDrawn = as; drawHead(now); body.replaceChildren(); }
    while (body.children.length > shown.length) body.lastChild.remove();
    while (body.children.length < shown.length) body.append(newLine(now.shown));
    const selected = selectedStrip()?.id ?? null;
    shown.forEach((row, i) => drawLine(body.children[i], row, now.shown, selected));
    place();
  }

  view.container.append(box);
  refresh();
  return { refresh };
}
