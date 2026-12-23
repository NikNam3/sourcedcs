'use strict';

// What the dock layout keeps of the maps: their panel ids and titles, and each one's place. Pure.

import { cleanType, FIRST_TYPE, isTacticalType, MAP_TYPES } from './map-types.js';

export const MAX_MAPS = 8;
const FIRST = 'map'; // the id the one map had before there were several, so a saved layout still finds it
const IDS = Array.from({ length: MAX_MAPS }, (_, i) => (i === 0 ? FIRST : `${FIRST}-${i + 1}`));
const MAX_ZOOM = 22;

export const isMapId = (id) => IDS.includes(id);
/** The lowest id no open map has; null when there are MAX_MAPS. */
export const nextMapId = (openIds) => IDS.find(id => !openIds.includes(id)) ?? null;
/** `GROUND LTAG`, `TACTICAL` */
export const mapLabel = ({ type, field }) => [MAP_TYPES[type].label, field].filter(Boolean).join(' ');
/** `MAP`, `MAP 2` for a tactical map, by its id; for another type its own name, with the airfield it shows. */
export function mapTitle(id, type = FIRST_TYPE, field = '') {
  if (!isTacticalType(type)) return mapLabel({ type, field });
  return id === FIRST ? 'MAP' : `MAP ${id.slice(FIRST.length + 1)}`;
}

const within = (v, limit) => Number.isFinite(v) && Math.abs(v) <= limit;

/** A place read back from storage, or null when it is not one. */
export function cleanPlace(raw) {
  const { center, zoom } = raw ?? {};
  if (!Array.isArray(center) || !within(center[0], 180) || !within(center[1], 90)) return null;
  if (!Number.isFinite(zoom) || zoom < 0 || zoom > MAX_ZOOM) return null;
  return { center: [center[0], center[1]], zoom };
}

/** A layout saved while the map could not be closed: its tab had no close button and its title was the bare id. Changed in place. */
export function migrateMapPanels(layout) {
  for (const panel of Object.values(layout?.panels ?? {})) {
    if (panel?.contentComponent !== 'map') continue;
    if (panel.tabComponent === 'no-close') delete panel.tabComponent;
    panel.title = mapTitle(panel.id, cleanType(panel.params?.type), panel.params?.field);
  }
  return layout;
}
