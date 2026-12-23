'use strict';

// The MAPS tab of the settings: what the maps of each radar type draw. It holds for every open map of the type at once, and for the next
// one. What a map keeps for itself (map-types.js `own`) is in the top bar (top-bar-cells.js) instead.

import { registerSettingsTab, getSetting } from '../settings-registry.js';
import { MAP_TYPES, SWITCHES } from './map-types.js';

const RADAR_TYPES = Object.keys(MAP_TYPES).filter(t => MAP_TYPES[t].radar);
const SHARED = SWITCHES.filter(s => !s.own);
const keyOf = (type, key) => `map${type}${key}`;
const listeners = new Set();

function fieldOf(type, s, i) {
  const at = { key: keyOf(type, s.key), label: s.label, title: s.title, default: MAP_TYPES[type].defaults[s.key],
    ...(i === 0 && { heading: `${MAP_TYPES[type].label} MAPS` }), onChange: () => listeners.forEach(fn => fn(type)) };
  if (typeof s.values[0] === 'boolean') return { ...at, type: 'toggle' };
  return { ...at, type: 'select', options: s.values.map(v => [v, String(v)]) };
}
registerSettingsTab('maps', RADAR_TYPES.flatMap(type => SHARED.map((s, i) => fieldOf(type, s, i))), { label: 'MAPS' });

/** What the settings say for a type. A select's value is stored as its text. */
export function sharedShow(type) {
  if (!MAP_TYPES[type].radar) return {};
  return Object.fromEntries(SHARED.map(({ key }) => { const v = getSetting(keyOf(type, key)); return [key, typeof v === 'string' ? Number(v) : v]; }));
}

/** @param {(type: string) => void} fn a setting of that type changed @returns {() => void} stops it */
export function onMapSettings(fn) { listeners.add(fn); return () => listeners.delete(fn); }
