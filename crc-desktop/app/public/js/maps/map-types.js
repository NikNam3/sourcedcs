'use strict';

// The types of map as data (docs/superpowers/specs/2026-12-23-map-panels-design.md §3.2): what each one is called, the switches on
// it has and what they start as. The server still says per contact whether it is an ATC or a tactical one (`scheme`); a type only
// chooses how an ATC contact and the background look. A further type is an entry here. Pure, and a leaf.

export const MAX_LEVEL = 660; // hundreds of feet: no upper limit
const OLD_MAX_LEVEL = 600;    // what `no upper limit` was in maps saved by v2.9.0
const ON_OFF = [false, true];
const AIRWAYS = ['Off', 'Low', 'High'];

/** Every switch a map can have; a type has those its defaults name. `own`: each map keeps its own, in the top bar; the others are settings (map-settings.js). */
export const SWITCHES = [
  { key: 'vector', own: true, label: 'Vector', values: [0, 30, 60, 120, 240], title: 'How far each aircraft flies in this time' },
  { key: 'history', label: 'History', values: [0, 1, 2, 3, 4, 5], title: 'Past positions' },
  { key: 'low', own: true, label: 'From', level: true, title: 'Lowest level shown. Your own flights, handoffs, alerts and emergencies always show' },
  { key: 'high', own: true, label: 'To', level: true, title: 'Highest level shown. Your own flights, handoffs, alerts and emergencies always show' },
  { key: 'sectors', label: 'Sectors', values: ON_OFF },
  { key: 'tma', label: 'TMA', values: ON_OFF, title: 'Approach airspace' },
  { key: 'ctr', label: 'CTR', values: ON_OFF, title: 'Control zones' },
  { key: 'minimums', label: 'MVA', values: ON_OFF, title: 'Lowest altitudes to vector an IFR flight at, in hundreds of feet' },
  { key: 'areas', label: 'P/R/D', values: ON_OFF, title: 'Areas that are hot, hot within the hour or always active' },
  { key: 'training', label: 'Training', values: ON_OFF, title: 'Training areas and military routes, also while they are cold' },
  { key: 'routes', label: 'Airways', values: AIRWAYS, title: 'On a Center map inside your own airspace' },
  { key: 'navaids', label: 'Navaids', values: ON_OFF },
  { key: 'points', label: 'Fixes', values: ON_OFF },
  { key: 'water', label: 'Water', values: ON_OFF },
  { key: 'borders', label: 'Borders', values: ON_OFF },
  { key: 'centrelines', label: 'Centrelines', values: ON_OFF, title: 'Taxiway centrelines' },
  { key: 'names', label: 'Names', values: ON_OFF },
];

const RADAR = { history: 5, low: 0, high: MAX_LEVEL, sectors: true, tma: true, areas: true, training: false, routes: 'Off', navaids: true, water: true, borders: false, names: false };

export const MAP_TYPES = {
  TACTICAL: { label: 'TACTICAL', lists: ['alerts', 'coast', 'runway'], defaults: {} },
  CENTER: { label: 'CENTER', rank: 3, radar: true, opens: true, lists: ['alerts', 'coast'], defaults: { ...RADAR, vector: 60, ctr: false, minimums: false, points: true } },
  APPROACH: { label: 'APPROACH', rank: 2, radar: true, perFacility: true, opens: true, lists: ['alerts', 'coast', 'runway'], defaults: { ...RADAR, vector: 0, ctr: true, minimums: true, points: false } },
  GROUND: { label: 'GROUND', rank: 1, opens: true, defaults: { history: 3, centrelines: true, names: true } }, // one airfield's
};
export const FIRST_TYPE = 'TACTICAL'; // what the one map was before there were types

export const cleanType = (raw) => (Object.hasOwn(MAP_TYPES, raw) ? raw : FIRST_TYPE);
/** Center and Approach: airspace, levels and vectors. */
export const isRadarType = (type) => MAP_TYPES[type].radar === true;
/** The map as it was: its background follows the theme. The other types draw their own. */
export const isTacticalType = (type) => type === FIRST_TYPE;
/** One map per Facility: two approach controls held at once are two maps, each round its own radars. */
export const isFacilityType = (type) => MAP_TYPES[type].perFacility === true;
/** How high its Positions stand, for what is worked top down (top-down.js); 0: it has no part in that. */
export const rankOf = (type) => MAP_TYPES[type].rank ?? 0;
export const isGroundType = (type) => type === 'GROUND';
/** Does the pointer on a contact open its label? */
export const opensLabels = (type) => MAP_TYPES[type].opens === true;
/** The lists on a map of this type (scope-lists/): a label shows its own alert, a list also the one off the screen. */
export const listsOf = (type) => MAP_TYPES[type].lists ?? [];
/** Has the type a switch of this name? */
export const hasSwitch = (type, key) => key in MAP_TYPES[type].defaults;

const isLevel = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_LEVEL;
const allowed = (s, v) => (s.level ? isLevel(v) : s.values.includes(v));

/** A map's switches read back from storage: what is missing or not a value of the switch is `defaults`'. */
export function cleanShow(type, raw, defaults = MAP_TYPES[type].defaults) {
  return Object.fromEntries(SWITCHES.filter(s => hasSwitch(type, s.key)).map(s => [s.key, allowed(s, raw?.[s.key]) && !(s.key === 'high' && raw.high === OLD_MAX_LEVEL) ? raw[s.key] : defaults[s.key]]));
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
