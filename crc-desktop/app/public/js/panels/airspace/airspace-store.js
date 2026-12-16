'use strict';

// The airspaces as crc-sync last sent them (crc-sync src/airspace/view.js): the areas, the rows ready to show, and the words each area
// takes now. Kept as they came; a lost connection changes nothing here, the next snapshot replaces it. A leaf: it imports nothing.

const EMPTY = Object.freeze({ state: null, areas: [], rows: [], words: {} });
let held = EMPTY;

/** A snapshot has the areas; a delta leaves them as they are. */
export function applyAirspaces({ state, areas = held.areas, rows, words }) { held = { state, areas, rows, words }; }

/** @returns {'OK'|'OLD'|'NONE'|null} of the airspace data; null before the first snapshot */
export const airspaceState = () => held.state;
export const airspaceAreas = () => held.areas;
export const airspaceRows = () => held.rows;
export const areaNamed = (code) => held.areas.find(a => a.id === code) ?? null;
/** The words this session may say about the area now. */
export const areaWords = (id) => held.words[id] ?? [];
