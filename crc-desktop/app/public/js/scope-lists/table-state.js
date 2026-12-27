'use strict';

// What a flight list keeps of itself beside its place: the columns shown, the order, how many rows, folded or not. Pure.

import { FLIGHT_COLUMNS, sortValue } from './flight-columns.js';

/** How many rows a list may have at most; 0: all. */
export const LENGTHS = [0, 3, 5, 10, 20];

/**
 * @param {{ columns: string[], off: string[], sort: string }} spec the list's columns in their order, those not shown at first, and what it is sorted by
 * @param {object} raw what the map kept @returns {{ shown: string[], sort: string, isDown: boolean, length: number, isFolded: boolean }}
 */
export function tableState({ columns, off, sort }, raw) {
  const hidden = Array.isArray(raw.off) ? raw.off : off;
  return { shown: columns.filter(k => k === columns[0] || !hidden.includes(k)), sort: columns.includes(raw.sort) ? raw.sort : sort, isDown: raw.isDown === true,
    length: LENGTHS.includes(raw.length) ? raw.length : 0, isFolded: raw.isFolded === true };
}

/** What to keep after a click on a header: that column, a second click the other way round. */
export const sortedBy = (state, key) => ({ sort: key, isDown: state.sort === key && !state.isDown });
/** What to keep after a click on a column in the menu. */
export const columnTurned = ({ columns }, state, key) => ({ off: columns.filter(k => (k === key ? state.shown.includes(k) : !state.shown.includes(k))) });

const compared = (a, b) => (typeof a === 'string' && typeof b === 'string' ? a.localeCompare(b, 'en', { numeric: true }) : a < b ? -1 : a > b ? 1 : 0);

/**
 * The rows in order, those with nothing to sort by last either way.
 * @param {object[]} rows @param {object} state tableState's
 * @param {string[]|null} held the ids as they stand while the pointer is over the list: they keep their places, a new one goes to the end
 */
export function inOrder(rows, { sort, isDown, length }, held = null) {
  const value = new Map(rows.map(r => [r, sortValue(sort, r)]));
  const by = (a, b) => {
    const [x, y] = [value.get(a), value.get(b)];
    if (x === null || y === null) return (x === null) - (y === null);
    return compared(x, y) * (isDown ? -1 : 1);
  };
  const place = (r) => { const i = held.indexOf(r.id); return i < 0 ? held.length : i; };
  const sorted = [...rows].sort((a, b) => (held && place(a) - place(b)) || by(a, b) || compared(a.flight.callsign, b.flight.callsign));
  return length ? sorted.slice(0, length) : sorted;
}

/** The widths of the shown columns, for a CSS grid. */
export const gridOf = (shown) => shown.map(k => `${FLIGHT_COLUMNS[k].width}ch`).join(' ');
