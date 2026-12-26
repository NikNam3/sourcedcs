'use strict';

// The open maps (docs/superpowers/specs/2026-12-23-map-panels-design.md). Each map panel is one view: its MapLibre map and what
// belongs to that map alone (label places, the pointer on a label, a measure line). Everything that draws takes a view or goes over readyViews().
// A leaf but for the label machine, which imports nothing.

import { IDLE } from './label-machine.js';

const views = new Set();
let used = null;

/** A view is drawn on from the moment `ready` is true (its style and layers are loaded). */
export function createView({ id, container, map, field = null, facility = null, type = 'TACTICAL', show = {}, save = () => {} }) {
  return {
    id, container, map, ready: false,
    type, field, facility, show,    // map-types.js: its type, the airfield of a Ground map, the Facility of an Approach map, and what its switches say
    save,                    // keeps `show` with the panel, after a change
    visible: true,           // false behind another tab (map-panel.js)
    scaled: '',              // what its text was last sized for (geojson.js scaleMap)
    look: null,              // the Ground map it is drawn as (ground-look.js)
    approaches: [],          // the Facilities whose Approach map's picture it draws too (approach-look.js)
    overApproach: false,     // it has taken over an Approach map, at any zoom
    routes: new Set(),       // the tracks whose route it shows (label-gestures.js)
    refresh: () => {},       // draws the map again after `show` changed (map-setup.js)
    label: IDLE,             // what the pointer does with a label (label-machine.js)
    openLabel: null,         // { id, lines, x, y, sizePx }: that label as last drawn (label-fields.js)
    labelOffsets: new Map(), // track id -> [dLat, dLon] from the track
    labelBoxes: new Map(),   // track id -> { halfW, halfH, nudgePx }, of the last drawing
    fitOwn: false,           // a new radar map waits for the controller's airspace, to show it
    pointAt: () => {},       // opens the label of a contact as the pointer on it does, null: none (label-gestures.js)
    turn: null,              // { heading, to }: the heading being drawn from a contact (heading-turn.js)
    measure: null,
  };
}

export function addView(view) { views.add(view); }

export function removeView(view) {
  view.ready = false;
  views.delete(view);
  if (used === view) used = null;
}

export function readyViews() { return [...views].filter(v => v.ready); }
/** Those the controller can see. */
export function visibleViews() { return readyViews().filter(v => v.visible); }

/** What a map is drawn as: the Ground map it stands for, else itself. */
export const lookOf = (view) => view?.look ?? view;

/** The pointer was on this map. */
export function useView(view) { used = view; }

/** The map the controller last worked on, else the first one; null with no map open. */
export function lastUsedView() { return used?.ready ? used : readyViews()[0] ?? null; }

/** Gives one GeoJSON source the same data on every map. */
export function setSourceData(source, data) {
  for (const { map } of readyViews()) map.getSource(source)?.setData(data);
}

export function forgetLabel(trackId) { for (const v of views) v.labelOffsets.delete(trackId); }
export function forgetLabels() { for (const v of views) v.labelOffsets.clear(); }
