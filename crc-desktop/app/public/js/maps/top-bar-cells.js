'use strict';

// The top bar's cells for the map last worked on, as EuroScope has them in its bar: how far ahead the vectors reach and, on a radar map, which
// levels are shown. They are that map's own and saved with it. With a Ground map in use they are away.

import { airspaceState } from '../panels/airspace/airspace-store.js';
import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { element } from '../panels/flight/element.js';
import { hasSwitch, stepped, SWITCHES, typedLevel, MAX_LEVEL } from './map-types.js';
import { lastUsedView } from './views.js';

const threes = (n) => String(n).padStart(3, '0');
const titleOf = (key) => SWITCHES.find(s => s.key === key).title;
const STATE_TEXT = { NONE: 'NO AIRSPACE DATA', OLD: 'AIRSPACES OLD' };

const mapWith = (key) => { const v = lastUsedView(); return v && hasSwitch(v.type, key) ? v : null; };

function change(key, value) {
  const view = mapWith(key);
  if (!view) return;
  view.show[key] = value;
  view.save(); view.refresh();
}

function vectorCell(redraw) {
  const cell = element('button', 'bar-cell'); cell.type = 'button'; cell.id = 'bar-vector'; cell.title = `${titleOf('vector')}. Right click: back`;
  const value = element('b');
  cell.append(element('i', '', 'VECTOR'), value);
  const step = (by) => { const view = mapWith('vector'); if (view) change('vector', stepped('vector', view.show.vector, by)); redraw(); };
  cell.addEventListener('click', () => step(1));
  cell.addEventListener('contextmenu', (e) => { e.preventDefault(); step(-1); });
  return { cell, draw(show) { value.textContent = show.vector ? `${show.vector} s` : 'OFF'; } };
}

function levelInput(key, redraw) {
  const input = element('input'); input.maxLength = 3; input.inputMode = 'numeric'; input.spellcheck = false; input.dataset.level = key; input.title = titleOf(key);
  input.addEventListener('focus', () => input.select());
  input.addEventListener('change', () => { const level = typedLevel(input.value); if (level !== null) change(key, level); redraw(true); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  return { input, draw(show, force) { if (force || document.activeElement !== input) input.value = threes(show[key]); } };
}

/** @param {HTMLElement} host */
export function mountMapCells(host) {
  const vector = vectorCell(() => draw()), low = levelInput('low', (f) => draw(f)), high = levelInput('high', (f) => draw(f));
  const levels = element('div', 'bar-cell'); levels.id = 'bar-levels';
  levels.append(element('i', '', 'LEVELS'), low.input, '–', high.input);
  const note = element('span', 'bar-cell bar-warn');
  host.append(vector.cell, levels, note);

  function draw(force = false) {
    const view = mapWith('vector'); // every map with airspace has it
    host.hidden = !view;
    if (!view) return;
    vector.draw(view.show);
    levels.hidden = !mapWith('low');
    if (!levels.hidden) { low.draw(view.show, force); high.draw(view.show, force); }
    levels.classList.toggle('filtering', view.show.low > 0 || view.show.high < MAX_LEVEL);
    note.textContent = STATE_TEXT[airspaceState()] ?? ''; note.hidden = !note.textContent;
  }
  onEfspChanged(['scope', 'airspace'], () => draw());
  draw();
}
