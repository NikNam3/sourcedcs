'use strict';

// The sign-on map: a second MapLibre of its own, so that it needs nothing of the scope's. It shows the places and says which was
// clicked; what a click means is picks.js's.

import { LABEL_DRAG_THRESHOLD_PX } from '../../label-drag-gate.js';
import { STYLE, addMapLayers, boundsOf, featuresOf } from './map-layers.js';
import { addMapImages } from './map-images.js';
import { createSectorMarks } from './sector-marks.js';
import { placeState } from './view.js';

const NEAR_PX = 8;

/**
 * @param {HTMLElement} container
 * @param {(place, positions: string[]) => void} choose
 * @returns {{ map, draw(places, picked, focus), resize() }}
 */
export function createSignOnMap(container, choose) {
  const map = new maplibregl.Map({ container, style: STYLE, center: [35, 38], zoom: 5, clickTolerance: LABEL_DRAG_THRESHOLD_PX,
    transformRequest: (url) => (url.startsWith('/') ? { url: location.origin + url } : { url }) });
  map.dragRotate.disable();
  map.touchZoomRotate.disableRotation();
  const marks = createSectorMarks(map, choose);
  let last = null;
  let ready = false;
  let framed = null; // the places the view was fitted to: again only when there are others

  /** The place under a click: an airport near it before the airspace it lies in. */
  function placeAt({ x, y }) {
    const near = map.queryRenderedFeatures([[x - NEAR_PX, y - NEAR_PX], [x + NEAR_PX, y + NEAR_PX]], { layers: ['airports'] });
    const hit = near[0] ?? map.queryRenderedFeatures([x, y], { layers: ['place-fill'] })[0];
    return hit ? last.places[hit.properties.index] : null;
  }

  function show() {
    if (!ready || !last) return;
    const { places, picked, focus } = last;
    const isFocused = (p) => focus?.facilityId === p.facilityId && focus.id === p.id;
    const stateOf = (p) => placeState(p, picked);
    const data = featuresOf(places, stateOf, isFocused);
    map.getSource('places').setData(data.places);
    map.getSource('marks').setData(data.marks);
    marks.draw(places, stateOf, picked);
    const key = places.map(p => p.id + p.outlines.length + !!p.at).join();
    const bounds = boundsOf(places);
    if (key !== framed && bounds) { map.fitBounds(bounds, { padding: 24, animate: false }); framed = key; }
  }

  map.on('load', () => { addMapImages(map); addMapLayers(map); ready = true; show(); });
  map.on('click', (e) => { const place = placeAt(e.point); if (place) choose(place, place.positions); });
  map.on('mousemove', (e) => { map.getCanvas().style.cursor = ready && last && placeAt(e.point) ? 'pointer' : ''; });

  return {
    map,
    draw(places, picked, focus) { last = { places, picked, focus }; show(); },
    resize: () => map.resize(),
  };
}
