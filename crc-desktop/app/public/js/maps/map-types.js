'use strict';

// The types of map as data (docs/superpowers/specs/2026-12-23-map-panels-design.md §3.2): what each one is called, the switches on
// it has and what they start as. On a TACTICAL map the server says per contact whether it is drawn as an ATC or a tactical one (`scheme`); on
// the others every contact is an ATC one, whichever radar of the session sees it (isAtcOn; docs/adr/0231). A further type is an entry here. Pure, and a leaf.

export const MAX_LEVEL = 660; // hundreds of feet: no upper limit
const OLD_MAX_LEVEL = 600;    // what `no upper limit` was in maps saved by v2.9.0
const ON_OFF = [false, true];
const AIRWAYS = ['Off', 'Low', 'High'];

/** The groups of the settings, as they stand there (panels/settings/maps-tab.js). */
export const GROUPS = ['AIRCRAFT', 'AIRSPACE', 'NAVIGATION', 'BACKGROUND', 'LISTS'];

/** Every switch a map can have; a type has those its defaults name. `own`: each map keeps its own, in the top bar; the others are settings (map-settings.js). */
export const SWITCHES = [
  { key: 'vector', own: true, label: 'Vector', values: [0, 30, 60, 120, 240], title: 'How far each aircraft flies in this time' },
  { key: 'low', own: true, label: 'From', level: true, title: 'Lowest level shown. Your own flights, handoffs, alerts and emergencies always show' },
  { key: 'high', own: true, label: 'To', level: true, title: 'Highest level shown. Your own flights, handoffs, alerts and emergencies always show' },
  { key: 'history', group: 'AIRCRAFT', label: 'History', values: [0, 1, 2, 3, 4, 5], title: 'Past positions' },
  { key: 'size', group: 'AIRCRAFT', label: 'Label size', values: [1, 2, 3, 4, 5] },
  { key: 'conflict', group: 'AIRCRAFT', label: 'Conflict paths', values: ON_OFF, title: 'The dashed paths to the closest point. The CA in the label always shows' },
  { key: 'ships', group: 'AIRCRAFT', label: 'Ships', values: ON_OFF },
  { key: 'locks', group: 'AIRCRAFT', label: 'Datalink locks', values: ON_OFF },
  { key: 'sectors', group: 'AIRSPACE', label: 'Sectors', values: ON_OFF },
  { key: 'tma', group: 'AIRSPACE', label: 'TMA', values: ON_OFF, title: 'Approach airspace' },
  { key: 'ctr', group: 'AIRSPACE', label: 'CTR', values: ON_OFF, title: 'Control zones' },
  { key: 'areas', group: 'AIRSPACE', label: 'P/R/D', values: ON_OFF, title: 'Areas that are hot, hot within the hour or always active' },
  { key: 'training', group: 'AIRSPACE', label: 'MOA / MTR', values: ON_OFF, title: 'Military operations areas, ATCAAs and military training routes, also while they are cold' },
  { key: 'minimums', group: 'AIRSPACE', label: 'MVA', values: ON_OFF, title: 'Lowest altitudes to vector an IFR flight at, in hundreds of feet' },
  { key: 'routes', group: 'NAVIGATION', label: 'Airways', values: AIRWAYS, title: 'On a Center map inside your own airspace' },
  { key: 'navaids', group: 'NAVIGATION', label: 'Navaids', values: ON_OFF },
  { key: 'points', group: 'NAVIGATION', label: 'Fixes', values: ON_OFF },
  { key: 'final', group: 'NAVIGATION', label: 'Final', values: [0, 10, 15, 25, 40], title: 'Length of the line out from the runway in use, nautical miles' },
  { key: 'centrelines', group: 'BACKGROUND', label: 'Taxi lines', values: ON_OFF, title: 'Taxiway centrelines' },
  { key: 'water', group: 'BACKGROUND', label: 'Water', values: ON_OFF },
  { key: 'borders', group: 'BACKGROUND', label: 'Borders', values: ON_OFF },
  { key: 'drawings', group: 'BACKGROUND', label: 'Mission drawings', values: ON_OFF, title: 'Shapes and texts drawn in the DCS mission' },
  { key: 'contours', group: 'BACKGROUND', label: 'Height contours', values: ON_OFF },
  { key: 'names', group: 'BACKGROUND', label: 'Names', values: ON_OFF, title: 'Names of airspace and fixes, or of taxiways and aprons' },
  { key: 'bright', group: 'BACKGROUND', label: 'Brightness', values: [1, 2, 3, 4, 5], title: 'Of the lines and names behind the aircraft' },
  // The lists on the scope (scope-lists/): a label shows its own alert, a list also the one off the screen.
  { key: 'alerts', group: 'LISTS', label: 'Alerts', values: ON_OFF, title: 'LA, CA and MCI' },
  { key: 'coast', group: 'LISTS', label: 'Coast', values: ON_OFF, title: 'Your flights without a radar return' },
  { key: 'sectorIn', group: 'LISTS', label: 'Sector inbound', values: ON_OFF, title: 'Flights that come into your airspace within 20 minutes' },
  { key: 'sectorOut', group: 'LISTS', label: 'Sector exit', values: ON_OFF, title: 'Your flights, and when each leaves your airspace' },
  { key: 'arrivals', group: 'LISTS', label: 'Arrivals', values: ON_OFF, title: 'Flights that land at your airfields' },
  { key: 'departures', group: 'LISTS', label: 'Departures', values: ON_OFF, title: 'Flights from your airfields, from the taxi on' },
  { key: 'runway', group: 'LISTS', label: 'Runway', values: ON_OFF, title: 'Runway alerts, at a tower' },
];

/** How large the contacts and their text are drawn, by the switch `size`. */
export const SCALE_OF_SIZE = [0.7, 0.85, 1, 1.25, 1.5];

const EVERY = { history: 5, size: 3, names: false };
const SCOPE = { ...EVERY, conflict: true, areas: true, training: false, alerts: true, coast: true };
const RADAR = { ...SCOPE, low: 0, high: MAX_LEVEL, sectors: true, tma: true, routes: 'Off', navaids: true, water: true, borders: false, bright: 3 };

export const MAP_TYPES = {
  TACTICAL: { label: 'TACTICAL', defaults: { ...SCOPE, vector: 60, ships: false, locks: true, sectors: false, training: true, navaids: false, points: false, drawings: true, contours: false, names: true, runway: true } },
  CENTER: { label: 'CENTER', rank: 3, radar: true, opens: true, defaults: { ...RADAR, vector: 60, ctr: false, minimums: false, points: true, final: 0, sectorIn: true, sectorOut: true } },
  APPROACH: { label: 'APPROACH', rank: 2, radar: true, perFacility: true, opens: true, defaults: { ...RADAR, vector: 0, ctr: true, minimums: true, points: false, final: 25, arrivals: true, departures: true, runway: true } },
  GROUND: { label: 'GROUND', rank: 1, opens: true, defaults: { ...EVERY, history: 3, ctr: true, centrelines: true, names: true, bright: 3 } }, // one airfield's
};
export const FIRST_TYPE = 'TACTICAL'; // what the one map was before there were types

export const cleanType = (raw) => (Object.hasOwn(MAP_TYPES, raw) ? raw : FIRST_TYPE);
/** Center and Approach: airspace, levels and vectors. */
export const isRadarType = (type) => MAP_TYPES[type].radar === true;
/** The map as it was: its background follows the theme. The other types draw their own. */
export const isTacticalType = (type) => type === FIRST_TYPE;
/** Is the contact drawn as an ATC one on a map of this type (none: as on the tactical map)? */
export const isAtcOn = (type, contact) => !!contact && (contact.scheme === 'ATC' || (!!type && !isTacticalType(type)));
/** One map per Facility: two approach controls held at once are two maps, each round its own radars. */
export const isFacilityType = (type) => MAP_TYPES[type].perFacility === true;
/** How high its Positions stand, for what is worked top down (top-down.js); 0: it has no part in that. */
export const rankOf = (type) => MAP_TYPES[type].rank ?? 0;
export const isGroundType = (type) => type === 'GROUND';
/** Does the pointer on a contact open its label? */
export const opensLabels = (type) => MAP_TYPES[type].opens === true;
/** Has the type a switch of this name? */
export const hasSwitch = (type, key) => key in MAP_TYPES[type].defaults;
/** The lists on a map of this type. */
export const listsOf = (type) => SWITCHES.filter(s => s.group === 'LISTS' && hasSwitch(type, s.key)).map(s => s.key);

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
