'use strict';

// The MAPS tab of the settings: what the maps of each type draw. It holds for every open map of the type at once, and for the next
// one. What a map keeps for itself (map-types.js `own`) is in the top bar (top-bar-cells.js) instead.

import { getSetting, registerSettingsTab, setSetting } from '../settings-registry.js';
import { hasSwitch, MAP_TYPES, stepped, SWITCHES } from './map-types.js';

const TYPES = Object.keys(MAP_TYPES);
const sharedOf = (type) => SWITCHES.filter(s => !s.own && hasSwitch(type, s.key));
const keyOf = (type, key) => `map${type}${key}`;
const listeners = new Set();

const fieldOf = (type, s) => ({ key: keyOf(type, s.key), type: 'select', label: s.label, title: s.title, options: s.values.map(v => [v, String(v)]),
  default: MAP_TYPES[type].defaults[s.key], onChange: () => listeners.forEach(fn => fn(type)) });
registerSettingsTab('maps', TYPES.flatMap(type => sharedOf(type).map(s => fieldOf(type, s))), { label: 'MAPS' });

const valueOf = (type, { key, values }) => { const v = getSetting(keyOf(type, key)); return values.find(x => String(x) === String(v)) ?? MAP_TYPES[type].defaults[key]; };

/** What the settings say for a type. */
export function sharedShow(type) {
  return Object.fromEntries(sharedOf(type).map(s => [s.key, valueOf(type, s)]));
}

/** One setting a value on (`by` 1) or back (-1), as a click on it does. */
export function stepShared(type, key, by) { setSetting(keyOf(type, key), stepped(key, sharedShow(type)[key], by)); }
/** Is anything of the type not as it was delivered? */
export const isChanged = (type) => Object.entries(sharedShow(type)).some(([key, v]) => v !== MAP_TYPES[type].defaults[key]);
export function resetShared(type) { for (const { key } of sharedOf(type)) setSetting(keyOf(type, key), MAP_TYPES[type].defaults[key]); }

/** @param {(type: string) => void} fn a setting of that type changed @returns {() => void} stops it */
export function onMapSettings(fn) { listeners.add(fn); return () => listeners.delete(fn); }
