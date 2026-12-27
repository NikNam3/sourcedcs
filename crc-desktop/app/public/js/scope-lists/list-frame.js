'use strict';

// The frame of a STARS system list on the scope (STATE-MODEL-PLAN-S4-ALERTS Task 7): a small box on the map with a
// title line and its rows, dragged by the title. Its place is list-place.js's;
// whether it shows is a setting (`view.show[key]`).

import { dragList, placeList } from './list-place.js';

/** Is the box drawn? `keepsEmpty`: it stands without rows too. */
export const boxDrawn = ({ present, shown, rowCount, keepsEmpty }) => present && shown && (rowCount > 0 || keepsEmpty);

/**
 * @param {{ container: HTMLElement, show: object, save: () => void }} view the map (maps/views.js)
 * @param {{ key:string, title:() => string, rows:() => {text:string, cls?:string}[], fallback:{x:number,y:number},
 *   buttons?: () => {label:string, title:string, onClick:() => void}[], present?: () => boolean, keepsEmpty?: () => boolean, shown?: () => boolean }} spec
 *   `present`: the list exists for this controller at all (the runway box only at a tower); `buttons` sit on the title line;
 *   `keepsEmpty`: its title says something without a row; `shown`: it is switched on, by the map's own switch unless told otherwise
 * @returns {{ refresh: () => void }}
 */
export function mountListFrame(view, { key, title, rows, fallback, buttons = () => [], present = () => true, keepsEmpty = () => false, shown = () => view.show[key] }) {
  const { container } = view;
  const box = document.createElement('div'); box.className = 'scope-list'; box.dataset.list = key;
  const bar = document.createElement('div'); bar.className = 'scope-list-bar';
  const head = document.createElement('div'); head.className = 'scope-list-title';
  const keys = document.createElement('span'); keys.className = 'scope-list-keys';
  bar.append(head, keys);
  const body = document.createElement('div'); body.className = 'scope-list-rows';
  box.append(bar, body);
  container.appendChild(box);

  const place = () => placeList(view, key, box, fallback);
  dragList(view, key, box, head, place);

  function refresh() {
    const now = rows();
    box.hidden = !boxDrawn({ present: present(), shown: shown(), rowCount: now.length, keepsEmpty: keepsEmpty() });
    if (box.hidden) return;
    head.textContent = title();
    keys.replaceChildren(...buttons().map(b => {
      const k = document.createElement('button'); k.type = 'button'; k.className = 'scope-list-key'; k.textContent = b.label; k.title = b.title;
      k.addEventListener('click', (e) => { e.stopPropagation(); b.onClick(); refresh(); });
      return k;
    }));
    body.replaceChildren(...now.map(r => { const d = document.createElement('div'); d.className = `scope-list-row${r.cls ? ` ${r.cls}` : ''}`; d.textContent = r.text; return d; }));
    place();
  }
  refresh();
  return { refresh };
}
