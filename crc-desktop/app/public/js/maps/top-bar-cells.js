'use strict';

// The top bar's cells for the radar map last worked on, as EuroScope has them in its bar: how far ahead the vectors reach and which levels
// are shown. They are that map's own and saved with it. With another kind of map in use they are away.

import { airspaceState } from '../panels/airspace/airspace-store.js';
import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { isRadarType, stepped, SWITCHES, typedLevel, MAX_LEVEL } from './map-types.js';
import { lastUsedView } from './views.js';

const el = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; return e; };
const threes = (n) => String(n).padStart(3, '0');
const titleOf = (key) => SWITCHES.find(s => s.key === key).title;
const STATE_TEXT = { NONE: 'NO AIRSPACE DATA', OLD: 'AIRSPACES OLD' };

const usedRadarMap = () => { const v = lastUsedView(); return v && isRadarType(v.type) ? v : null; };

function change(key, value) {
  const view = usedRadarMap();
  if (!view) return;
  view.show[key] = value;
  view.save(); view.refresh();
}

function vectorCell(redraw) {
  const cell = el('button', 'bar-cell'); cell.type = 'button'; cell.id = 'bar-vector'; cell.title = `${titleOf('vector')}. Right click: back`;
  const value = el('b');
  cell.append(el('i', '', 'VECTOR'), value);
  const step = (by) => { const view = usedRadarMap(); if (view) change('vector', stepped('vector', view.show.vector, by)); redraw(); };
  cell.addEventListener('click', () => step(1));
  cell.addEventListener('contextmenu', (e) => { e.preventDefault(); step(-1); });
  return { cell, draw(show) { value.textContent = show.vector ? `${show.vector} s` : 'OFF'; } };
}

function levelInput(key, redraw) {
  const input = el('input'); input.maxLength = 3; input.inputMode = 'numeric'; input.spellcheck = false; input.dataset.level = key; input.title = titleOf(key);
  input.addEventListener('focus', () => input.select());
  input.addEventListener('change', () => { const level = typedLevel(input.value); if (level !== null) change(key, level); redraw(true); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  return { input, draw(show, force) { if (force || document.activeElement !== input) input.value = threes(show[key]); } };
}

/** @param {HTMLElement} host */
export function mountMapCells(host) {
  const vector = vectorCell(() => draw()), low = levelInput('low', (f) => draw(f)), high = levelInput('high', (f) => draw(f));
  const levels = el('div', 'bar-cell'); levels.id = 'bar-levels';
  levels.append(el('i', '', 'LEVELS'), low.input, '–', high.input);
  const note = el('span', 'bar-cell bar-warn');
  host.append(vector.cell, levels, note);

  function draw(force = false) {
    const view = usedRadarMap();
    host.hidden = !view;
    if (!view) return;
    vector.draw(view.show); low.draw(view.show, force); high.draw(view.show, force);
    levels.classList.toggle('filtering', view.show.low > 0 || view.show.high < MAX_LEVEL);
    note.textContent = STATE_TEXT[airspaceState()] ?? ''; note.hidden = !note.textContent;
  }
  onEfspChanged(['scope', 'airspace'], () => draw());
  draw();
}
