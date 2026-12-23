'use strict';

// The frame of a STARS system list on the scope (STATE-MODEL-PLAN-S4-ALERTS Task 7): a small box on the map with a
// title line and its rows, dragged by the title. Its place and whether it shows belong to its map (`view.show.lists[key]`,
// saved with the map's panel), so two open maps never move each other's. A list that hides while empty shows its title
// while the Lists menu is open, to be placed. Imports nothing.

/** The place inside the map: `place` clamped so the whole frame stays visible, else `fallback`. */
export function clampPlace(place, mapSize, frameSize, fallback = { x: 8, y: 8 }) {
  const p = place && Number.isFinite(place.x) && Number.isFinite(place.y) ? place : fallback;
  return {
    x: Math.max(0, Math.min(p.x, mapSize.width - frameSize.width)),
    y: Math.max(0, Math.min(p.y, mapSize.height - frameSize.height)),
  };
}

const stored = (view, key) => view.show.lists?.[key] ?? {};
function store(view, key, over) {
  view.show.lists = { ...view.show.lists, [key]: { ...stored(view, key), ...over } };
  view.save();
}

/** Whether the list shows on this map (on by default). */
export function listShown(view, key) { return stored(view, key).on !== false; }
export function setListShown(view, key, on) { store(view, key, { on: !!on }); }

/** Is the box drawn? `keepsEmpty`: it stands without rows too; `placing`: the Lists menu is open. */
export function boxDrawn({ present, shown, rowCount, keepsEmpty, placing }) {
  return present && shown && (rowCount > 0 || keepsEmpty || placing);
}

/**
 * @param {{ container: HTMLElement, show: object, save: () => void }} view the map (maps/views.js)
 * @param {{ key:string, title:() => string, rows:() => {text:string, cls?:string}[], fallback:{x:number,y:number},
 *   buttons?: () => {label:string, title:string, onClick:() => void}[], present?: () => boolean, keepsEmpty?: () => boolean }} spec
 *   `present`: the list exists for this controller at all (the runway box only at a tower); `buttons` sit on the title line;
 *   `keepsEmpty`: its title says something without a row
 * @returns {{ refresh: (placing?: boolean) => void }}
 */
export function mountListFrame(view, { key, title, rows, fallback, buttons = () => [], present = () => true, keepsEmpty = () => false }) {
  const { container } = view;
  let placing = false;
  const box = document.createElement('div'); box.className = 'scope-list'; box.dataset.list = key;
  const bar = document.createElement('div'); bar.className = 'scope-list-bar';
  const head = document.createElement('div'); head.className = 'scope-list-title';
  const keys = document.createElement('span'); keys.className = 'scope-list-keys';
  bar.append(head, keys);
  const body = document.createElement('div'); body.className = 'scope-list-rows';
  box.append(bar, body);
  container.appendChild(box);

  const place = () => {
    const p = clampPlace(stored(view, key).place, { width: container.clientWidth, height: container.clientHeight },
      { width: box.offsetWidth, height: box.offsetHeight }, fallback);
    box.style.left = `${p.x}px`; box.style.top = `${p.y}px`;
  };
  head.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const start = { x: e.clientX - box.offsetLeft, y: e.clientY - box.offsetTop };
    const move = (m) => { box.style.left = `${m.clientX - start.x}px`; box.style.top = `${m.clientY - start.y}px`; };
    const up = () => {
      head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up);
      store(view, key, { place: { x: box.offsetLeft, y: box.offsetTop } }); place();
    };
    head.setPointerCapture(e.pointerId); // the drag stays with the title, also in a window of its own
    head.addEventListener('pointermove', move); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
  });

  function refresh(nowPlacing = placing) {
    placing = nowPlacing;
    const now = rows();
    box.hidden = !boxDrawn({ present: present(), shown: listShown(view, key), rowCount: now.length, keepsEmpty: keepsEmpty(), placing });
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
