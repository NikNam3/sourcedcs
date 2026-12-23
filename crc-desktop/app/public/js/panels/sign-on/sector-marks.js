'use strict';

// A sector's mark on the sign-on map: its number and a small box for each layer, the highest on top. A click on a box is that
// layer alone.

import { element } from '../flight/element.js';
import { positionState } from './view.js';
import { hasLayers, labelOf } from './map-layers.js';

const DRAG_PX = 5;

/** A click that did not begin as a drag of the map under it. */
function onClick(node, fn) {
  let from = null;
  node.addEventListener('mousedown', (e) => { from = [e.clientX, e.clientY]; });
  node.addEventListener('click', (e) => {
    e.stopPropagation();
    if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < DRAG_PX) fn();
  });
}

/** @param {object} map @param {(place, positions: string[]) => void} choose */
export function createSectorMarks(map, choose) {
  let shown = [];
  return {
    draw(all, placeStateOf, picks) {
      shown.forEach(m => m.remove());
      const airports = all.filter(p => p.at).map(p => p.at);
      shown = all.filter(hasLayers).flatMap((place) => {
        const at = labelOf(place, airports);
        if (!at) return [];
        const root = element('div', `sign-on-sector ${placeStateOf(place)}`);
        const number = element('span', 'sign-on-number', place.id);
        onClick(number, () => choose(place, place.positions));
        const boxes = element('span', 'sign-on-boxes');
        for (const { positionId, letter, limits } of [...place.layers].reverse()) {
          const box = element('i', positionState(place.facilityId, positionId, picks), '', [`${place.id}${letter}`, limits, picks.holderOf(positionId)].filter(Boolean).join('  '));
          box.dataset.position = positionId;
          onClick(box, () => choose(place, [positionId]));
          boxes.append(box);
        }
        root.append(number, boxes);
        const who = [...new Set(place.positions.map(picks.holderOf).filter(Boolean))].join(' ');
        if (who) root.append(element('span', 'sign-on-who', who));
        return [new maplibregl.Marker({ element: root }).setLngLat([at.lon, at.lat]).addTo(map)];
      });
    },
  };
}
