'use strict';

// One row of the AIRSPACE panel (docs/wip/DES-AIRSPACE.md §3.7): code, block, times, HOT or COLD, callsigns. A row this session may not
// change is the same row as text. `on` says what a click does; the field being typed in is handed in as its input element.

import { element } from '../flight/element.js';
import { fieldLabel, fieldText, sameField } from './field-edit.js';

const kindOf = (area) => (area.kind === 'AREA' ? area.type : area.kind);
const what = ({ name, airspaceClass, ...area }) => `${name}, ${airspaceClass ? `class ${airspaceClass}` : kindOf(area)}`;

/**
 * @param {object} row RowView
 * @param {object|null} area its AreaView
 * @param {{ edit: { field, input }|null, said: string }} now
 * @param {{ edit(row, field), turn(row) }} on
 */
export function rowElement(row, area, { edit, said }, on) {
  const field = (f, className, text, title = fieldLabel(f)) => {
    if (edit && sameField(edit.field, f)) return edit.input;
    if (!row.mayChange) return element('span', className, text, f.kind === 'callsign' ? title : '');
    const button = element('button', `air-field ${className}`.trim(), text, title);
    button.addEventListener('click', () => on.edit(row, f));
    return button;
  };
  const plainField = (kind) => field({ kind }, '', fieldText(row, { kind }));

  function state() {
    const text = row.hot ? 'HOT' : 'COLD';
    if (!row.mayChange) return element('span', 'air-state', text);
    const button = element('button', 'air-state air-switch', text, row.hot ? 'Cold now' : 'Hot now');
    button.addEventListener('click', () => on.turn(row));
    return button;
  }

  function callsign({ callsign: text, inside, waiting }) {
    const [className, title] = inside ? ['is-inside', 'Inside'] : waiting ? ['is-waiting', 'No strip yet'] : ['', row.hot === false ? 'Booked' : 'Not inside'];
    return field({ kind: 'callsign', from: text }, className, text, title);
  }

  const el = element('div', `air-row${row.hot ? ' is-hot' : ''}`);
  el.dataset.row = row.key;
  const times = element('span', 'air-times');
  if (row.bookingId !== null) times.append(plainField('start'), element('span', '', '–'), plainField('end'));
  const block = element('span', 'air-block');
  if (row.block !== null) block.append(row.bookingId === null ? element('span', '', row.block) : plainField('block'));   // a place's own limits
  el.append(element('b', 'air-code', row.airspaceId, area ? what(area) : ''), block, times, row.hot === null ? element('span', '') : state());
  const add = { kind: 'callsign', from: null };
  const adding = edit !== null && sameField(edit.field, add);
  if (row.mayChange && !adding) el.append(field(add, 'air-add', '+', 'Add a callsign'));

  const who = element('div', 'air-callsigns');
  who.append(...row.callsigns.map(callsign));
  if (edit?.field.from && !row.callsigns.some(c => c.callsign === edit.field.from)) who.append(edit.input); // another took it away meanwhile
  if (adding) who.append(edit.input);
  if (who.children.length > 0) el.append(who);
  if (said) { const line = element('div', 'air-said', said); line.setAttribute('role', 'alert'); el.append(line); }
  return el;
}
