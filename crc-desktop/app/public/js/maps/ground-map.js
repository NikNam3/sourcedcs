'use strict';

// A Ground map: one airfield as a surface radar shows it. The place and the runway ends come with the Facility directory, which may
// arrive after the map has opened.

import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { groundOf } from '../panels/efsp/facility-topology.js';
import { onCharts } from './charts.js';
import { paintGroundMap, registerGroundLayers } from './ground-layers.js';
import { followGroundNames } from './ground-names.js';
import { serveGroundSymbols } from './ground-symbols.js';
import { isGroundType } from './map-types.js';
import { readyViews } from './views.js';

const ZOOM = 14.2; // a large airfield fills the map

/** Where a new Ground map opens, or null while the airfield is not known. */
export function groundPlace(field) {
  const at = groundOf(field)?.at;
  return at ? { center: [at.lon, at.lat], zoom: ZOOM } : null;
}

/** Gives a map what a Ground map has; once, though a radar map may become one again and again (ground-look.js). */
export function openGroundMap(view) {
  if (!view.map.getSource('ground-names')) {
    serveGroundSymbols(view.map);
    registerGroundLayers(view.map, groundOf(view.field)?.at?.lat ?? view.map.getCenter().lat);
    followGroundNames(view.map);
  }
  // The targets grow with the airfield; close in one is as large as a fighter is.
  view.map.setLayoutProperty('center-targets', 'icon-size', ['interpolate', ['exponential', 2], ['zoom'], 12, 0.6, 15, 0.85, 16.5, 1.2, 19, 6]);
  view.map.setLayoutProperty('atc-labels', 'icon-text-fit-padding', [1, 3, 1, 3]);
}

export function drawGroundMap(view) { paintGroundMap(view, groundOf(view.field)?.ends ?? []); }

const redraw = () => readyViews().filter(v => isGroundType(v.type)).forEach(drawGroundMap);
onEfspChanged(['snapshot', 'airspace'], redraw);
onCharts(redraw);
