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
const WHICH = ['field', 'facility'];
/** The same map: its type, and the airfield or the Facility of a type that has one map for each. Several copies of it may be open. */
export const sameMap = (a, b) => a.type === b.type && WHICH.every(k => (a[k] ?? null) === (b[k] ?? null));
const nameOf = (v) => (typeof v === 'string' && v ? v : undefined);
/** Which map a panel's saved parameters say it is; `copy` 1 for the first of its kind. */
export function cleanMap(params) {
  const copy = params?.copy;
  return { type: cleanType(params?.type), field: nameOf(params?.field), facility: nameOf(params?.facility), copy: Number.isInteger(copy) && copy > 1 && copy <= MAX_MAPS ? copy : 1 };
}
/** What of a map goes into its panel's parameters. */
export const mapParams = ({ type, field, facility, copy = 1 }) => ({ type, ...(field && { field }), ...(facility && { facility }), ...(copy > 1 && { copy }) });
/** The lowest number no open copy of this map has. */
export function freeCopy(map, open) {
  const taken = open.filter(o => sameMap(o, map)).map(o => o.copy);
  let copy = 1;
  while (taken.includes(copy)) copy++;
  return copy;
}

/** `GROUND LTAG`, `APPROACH INCIRLIK`, `CENTER` */
export const mapLabel = ({ type, field, facility }) => [MAP_TYPES[type].label, field, facility].filter(Boolean).join(' ');
/** `MAP`, `MAP 2` for a tactical map, by its id; for another type its own name, with its number from the second copy on. */
export function mapTitle(id, map = {}) {
  const { type = FIRST_TYPE, copy = 1 } = map;
  if (!isTacticalType(type)) return mapLabel({ ...map, type }) + (copy > 1 ? ` ${copy}` : '');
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

/** A layout saved while the map could not be closed: its tab had no close button and its title was the bare id. And one from before copies
 * had numbers: the second of the same map gets one. Changed in place. */
export function migrateMapPanels(layout) {
  const before = [];
  for (const panel of Object.values(layout?.panels ?? {})) {
    if (panel?.contentComponent !== 'map') continue;
    if (panel.tabComponent === 'no-close') delete panel.tabComponent;
    const map = cleanMap(panel.params);
    if (before.some(o => sameMap(o, map) && o.copy === map.copy)) { map.copy = freeCopy(map, before); panel.params = { ...panel.params, copy: map.copy }; }
    before.push(map);
    panel.title = mapTitle(panel.id, map);
  }
  return layout;
}
