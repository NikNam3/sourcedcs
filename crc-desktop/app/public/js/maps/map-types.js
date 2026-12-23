'use strict';

// The types of map as data (docs/superpowers/specs/2026-12-23-map-panels-design.md §3.2): what each one is called, the switches on
// it has and what they start as. The server still says per contact whether it is an ATC or a tactical one (`scheme`); a type only
// chooses how an ATC contact and the background look. A further type is an entry here. Pure, and a leaf.

const MAX_LEVEL = 600; // hundreds of feet
const ON_OFF = [false, true];

/** Every switch a radar map can have. `own`: each map keeps its own, in the top bar; the others are settings (map-settings.js). */
export const SWITCHES = [
  { key: 'vector', own: true, label: 'Vector', values: [0, 30, 60, 120, 240], title: 'How far each aircraft flies in this time' },
  { key: 'history', label: 'History', values: [0, 1, 2, 3, 4, 5], title: 'Past positions' },
  { key: 'low', own: true, label: 'From', level: true, title: 'Lowest level shown. Your own flights, handoffs, alerts and emergencies always show' },
  { key: 'high', own: true, label: 'To', level: true, title: 'Highest level shown. Your own flights, handoffs, alerts and emergencies always show' },
  { key: 'sectors', label: 'Sectors', values: ON_OFF },
  { key: 'tma', label: 'TMA', values: ON_OFF, title: 'Approach airspace' },
  { key: 'ctr', label: 'CTR', values: ON_OFF, title: 'Control zones' },
  { key: 'areas', label: 'P/R/D', values: ON_OFF, title: 'Areas that are hot, hot within the hour or always active' },
  { key: 'training', label: 'Training', values: ON_OFF, title: 'Training areas and military routes, also while they are cold' },
  { key: 'points', label: 'Fixes', values: ON_OFF },
  { key: 'water', label: 'Water', values: ON_OFF },
  { key: 'borders', label: 'Borders', values: ON_OFF },
  { key: 'names', label: 'Names', values: ON_OFF, title: 'Names of areas and fixes' },
];

const RADAR = { history: 5, low: 0, high: MAX_LEVEL, sectors: true, tma: true, areas: true, training: false, water: true, borders: false, names: false };

export const MAP_TYPES = {
  TACTICAL: { label: 'TACTICAL', radar: false, defaults: {} },
  CENTER: { label: 'CENTER', radar: true, defaults: { ...RADAR, vector: 60, ctr: false, points: true } },
  APPROACH: { label: 'APPROACH', radar: true, defaults: { ...RADAR, vector: 0, ctr: true, points: false } },
};
export const FIRST_TYPE = 'TACTICAL'; // what the one map was before there were types

export const cleanType = (raw) => (Object.hasOwn(MAP_TYPES, raw) ? raw : FIRST_TYPE);
export const isRadarType = (type) => MAP_TYPES[type].radar;

const isLevel = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_LEVEL;
const allowed = (s, v) => (s.level ? isLevel(v) : s.values.includes(v));

/** A map's switches read back from storage: what is missing or not a value of the switch is `defaults`'. */
export function cleanShow(type, raw, defaults = MAP_TYPES[type].defaults) {
  if (!isRadarType(type)) return {};
  return Object.fromEntries(SWITCHES.map(s => [s.key, allowed(s, raw?.[s.key]) ? raw[s.key] : defaults[s.key]]));
}

/** The value a click steps to, or a right click back to. */
export function stepped(key, value, by = 1) {
  const { values } = SWITCHES.find(s => s.key === key);
  return values[(values.indexOf(value) + by + values.length) % values.length];
}

/** A typed level, `90` or `090`; null when it is none. */
export function typedLevel(text) {
  const t = text.trim();
  return /^\d{1,3}$/.test(t) && isLevel(Number(t)) ? Number(t) : null;
}
