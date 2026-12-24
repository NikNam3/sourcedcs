'use strict';

// DISPLAY, MAPS: what the maps of each type draw, one column per type. An empty cell: that type has no such setting.

import { isChanged, onMapSettings, resetShared, sharedShow, stepShared } from '../../maps/map-settings.js';
import { GROUPS, hasSwitch, MAP_TYPES, SWITCHES } from '../../maps/map-types.js';
import { valueButton } from '../../value-button.js';
import { element } from '../flight/element.js';
import { backButton } from './parts.js';

const COLUMNS = ['CENTER', 'APPROACH', 'GROUND', 'TACTICAL'];

function headRow(draws) {
  const tr = element('tr');
  tr.append(element('th'));
  for (const type of COLUMNS) {
    const th = element('th', '', MAP_TYPES[type].label), back = backButton(() => resetShared(type));
    th.append(back);
    draws.push(() => { back.hidden = !isChanged(type); });
    tr.append(th);
  }
  return tr;
}

function groupRow(group) {
  const tr = element('tr', 'set-group'), td = element('td', '', group);
  td.colSpan = COLUMNS.length + 1;
  tr.append(td);
  return tr;
}

function switchRow({ key, label, title }, draws) {
  const tr = element('tr'), name = element('td', '', label);
  if (title) name.title = title;
  tr.append(name);
  for (const type of COLUMNS) {
    const td = element('td', 'set-cell');
    if (hasSwitch(type, key)) {
      const b = valueButton({ read: () => sharedShow(type)[key], step: (by) => stepShared(type, key, by), label: `${MAP_TYPES[type].label} ${label}`, title });
      b.element.dataset.set = `${type} ${key}`;
      draws.push(b.draw);
      td.append(b.element);
    }
    tr.append(td);
  }
  return tr;
}

export function buildMapsTab() {
  const table = element('table', 'set-table'), draws = [];
  const draw = () => draws.forEach(f => f());
  table.append(headRow(draws));
  for (const group of GROUPS) table.append(groupRow(group), ...SWITCHES.filter(s => s.group === group).map(s => switchRow(s, draws)));
  onMapSettings(draw);
  draw();
  return { elements: [table], show: draw };
}
