'use strict';

// The MAPS tab of the settings: what the maps of each type with switches draw. It holds for every open map of the type at once, and for the next
// one. What a map keeps for itself (map-types.js `own`) is in the top bar (top-bar-cells.js) instead.

import { registerSettingsTab, getSetting } from '../settings-registry.js';
import { hasSwitch, MAP_TYPES, SWITCHES } from './map-types.js';

const TYPES = Object.keys(MAP_TYPES);
const sharedOf = (type) => SWITCHES.filter(s => !s.own && hasSwitch(type, s.key));
const keyOf = (type, key) => `map${type}${key}`;
const listeners = new Set();

function fieldOf(type, s, i) {
  const at = { key: keyOf(type, s.key), label: s.label, title: s.title, default: MAP_TYPES[type].defaults[s.key],
    ...(i === 0 && { heading: `${MAP_TYPES[type].label} MAPS` }), onChange: () => listeners.forEach(fn => fn(type)) };
  if (typeof s.values[0] === 'boolean') return { ...at, type: 'toggle' };
  return { ...at, type: 'select', options: s.values.map(v => [v, String(v)]) };
}
registerSettingsTab('maps', TYPES.flatMap(type => sharedOf(type).map((s, i) => fieldOf(type, s, i))), { label: 'MAPS' });

/** What the settings say for a type. A select's value is stored as its text. */
export function sharedShow(type) {
  return Object.fromEntries(sharedOf(type).map(({ key, values }) => { const v = getSetting(keyOf(type, key)); return [key, values.find(x => String(x) === String(v))]; }));
}

/** @param {(type: string) => void} fn a setting of that type changed @returns {() => void} stops it */
export function onMapSettings(fn) { listeners.add(fn); return () => listeners.delete(fn); }
