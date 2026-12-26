'use strict';

// Where a list stands on its map, and its drag. What a list keeps of itself belongs to its map (`view.show.lists[key]`, saved with the map's
// panel), so two open maps never move each other's. Imports nothing.

/** The place inside the map: `place` clamped so the whole frame stays visible, else `fallback`. */
export function clampPlace(place, mapSize, frameSize, fallback = { x: 8, y: 8 }) {
  const p = place && Number.isFinite(place.x) && Number.isFinite(place.y) ? place : fallback;
  return {
    x: Math.max(0, Math.min(p.x, mapSize.width - frameSize.width)),
    y: Math.max(0, Math.min(p.y, mapSize.height - frameSize.height)),
  };
}

/** What the list keeps: `place`, and what a table adds (table-state.js). */
export const kept = (view, key) => view.show.lists?.[key] ?? {};
export function keep(view, key, changes) {
  view.show.lists = { ...view.show.lists, [key]: { ...kept(view, key), ...changes } };
  view.save();
}

const _dragged = new WeakSet(); // the boxes under the pointer now

/** Puts `box` where it was left on the map; one that is being dragged stays with the pointer. */
export function placeList(view, key, box, fallback) {
  if (_dragged.has(box)) return;
  const { container } = view;
  const p = clampPlace(kept(view, key).place, { width: container.clientWidth, height: container.clientHeight }, { width: box.offsetWidth, height: box.offsetHeight }, fallback);
  box.style.left = `${p.x}px`; box.style.top = `${p.y}px`;
}

/** Lets `handle` drag `box`; `onDrop` after its place was kept. */
export function dragList(view, key, box, handle, onDrop) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault(); e.stopPropagation();
    const start = { x: e.clientX - box.offsetLeft, y: e.clientY - box.offsetTop };
    _dragged.add(box);
    const move = (m) => { box.style.left = `${m.clientX - start.x}px`; box.style.top = `${m.clientY - start.y}px`; };
    const up = () => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      _dragged.delete(box);
      keep(view, key, { place: { x: box.offsetLeft, y: box.offsetTop } });
      onDrop();
    };
    handle.setPointerCapture(e.pointerId); // the drag stays with the handle, also in a window of its own
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  });
}
