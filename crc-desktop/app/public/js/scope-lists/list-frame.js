'use strict';

// The frame of a STARS system list on the scope (STATE-MODEL-PLAN-S4-ALERTS Task 7): a small box on the map with a
// title line and its rows, dragged by the title, its place and whether it shows kept per user in
// `settings.scopeLists[key]` (never synced). An empty list shows its title only, as on the TCW.

import { settings, saveSettings } from '../settings.js';
import { windowOf } from '../windows.js';

/** The place inside the map: `place` clamped so the whole frame stays visible, else `fallback`. */
export function clampPlace(place, mapSize, frameSize, fallback = { x: 8, y: 8 }) {
  const p = place && Number.isFinite(place.x) && Number.isFinite(place.y) ? place : fallback;
  return {
    x: Math.max(0, Math.min(p.x, mapSize.width - frameSize.width)),
    y: Math.max(0, Math.min(p.y, mapSize.height - frameSize.height)),
  };
}

const stored = (key) => (settings.scopeLists && settings.scopeLists[key]) || {};
function store(key, over) {
  settings.scopeLists = { ...(settings.scopeLists || {}), [key]: { ...stored(key), ...over } };
  saveSettings();
}

/** Whether the list shows (on by default). */
export function listShown(key) { return stored(key).on !== false; }
export function setListShown(key, on) { store(key, { on: !!on }); }

/**
 * @param {HTMLElement} container the map's container
 * @param {{ key:string, title:() => string, rows:() => {text:string, cls?:string}[], fallback:{x:number,y:number},
 *   buttons?: () => {label:string, title:string, onClick:() => void}[], present?: () => boolean }} spec `present`: the
 *   list exists for this controller at all (the runway box only at a tower); `buttons` sit on the title line
 * @returns {{ refresh: () => void }}
 */
export function mountListFrame(container, { key, title, rows, fallback, buttons = () => [], present = () => true }) {
  const box = document.createElement('div'); box.className = 'scope-list'; box.dataset.list = key;
  const bar = document.createElement('div'); bar.className = 'scope-list-bar';
  const head = document.createElement('div'); head.className = 'scope-list-title';
  const keys = document.createElement('span'); keys.className = 'scope-list-keys';
  bar.append(head, keys);
  const body = document.createElement('div'); body.className = 'scope-list-rows';
  box.append(bar, body);
  container.appendChild(box);

  const place = () => {
    const p = clampPlace(stored(key).place, { width: container.clientWidth, height: container.clientHeight },
      { width: box.offsetWidth, height: box.offsetHeight }, fallback);
    box.style.left = `${p.x}px`; box.style.top = `${p.y}px`;
  };
  head.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const win = windowOf(head); // the map may be in a window of its own
    const start = { x: e.clientX - box.offsetLeft, y: e.clientY - box.offsetTop };
    const move = (m) => { box.style.left = `${m.clientX - start.x}px`; box.style.top = `${m.clientY - start.y}px`; };
    const up = () => {
      win.removeEventListener('pointermove', move); win.removeEventListener('pointerup', up);
      store(key, { place: { x: box.offsetLeft, y: box.offsetTop } }); place();
    };
    win.addEventListener('pointermove', move); win.addEventListener('pointerup', up);
  });

  function refresh() {
    box.hidden = !present() || !listShown(key);
    if (box.hidden) return;
    head.textContent = title();
    keys.replaceChildren(...buttons().map(b => {
      const k = document.createElement('button'); k.type = 'button'; k.className = 'scope-list-key'; k.textContent = b.label; k.title = b.title;
      k.addEventListener('click', (e) => { e.stopPropagation(); b.onClick(); refresh(); });
      return k;
    }));
    body.replaceChildren(...rows().map(r => { const d = document.createElement('div'); d.className = `scope-list-row${r.cls ? ` ${r.cls}` : ''}`; d.textContent = r.text; return d; }));
    place();
  }
  refresh();
  return { refresh };
}
