'use strict';

// Which maps the held Positions work on (docs/adr/0201). crc-sync says it per Position (facility-topology.js mapsOf); this says what is
// offered, and what opens and closes when the Positions change. Pure.

import { mapsOf } from '../panels/efsp/facility-topology.js';

/** One map each: its type, and the airfield for a type that shows one airfield. */
export const sameMap = (a, b) => a.type === b.type && (a.field ?? null) === (b.field ?? null);
const without = (list, others) => list.filter(m => !others.some(o => sameMap(o, m)));
const once = (list) => list.filter((m, i) => list.findIndex(o => sameMap(o, m)) === i);

/** @param {string[]} positions @returns {{ type: string, field?: string }[]} what may be opened, each once */
export const offeredMaps = (positions) => once(positions.flatMap(mapsOf));

/**
 * The rows of the PANELS panel: one per map the held Positions work on, and per other map that is open. With no Position held, those that
 * were there before stay, so a map closed by its row can be opened by it again.
 * @param {object[]} before the rows until now @returns {{ type: string, field?: string }[]}
 */
export const rowMaps = (before, positions, open) => once([...(positions.length ? offeredMaps(positions) : before), ...open])
  .map(({ type, field }) => ({ type, ...(field && { field }) }));

/**
 * @param {string[]} before the Positions held until now @param {string[]} now
 * @param {{ id: string, type: string, field?: string }[]} open the maps that are open
 * @returns {{ open: { type: string, field?: string }[], close: string[] }} the first map of each Position just taken, unless it is open; and
 *   every open map none of the Positions works on. With the same Positions, or none, nothing changes: a map left open is there again after a reconnect
 */
export function mapsAfter(before, now, open) {
  const same = now.length === before.length && now.every(p => before.includes(p));
  if (!now.length || same) return { open: [], close: [] };
  const taken = now.filter(p => !before.includes(p));
  const offered = offeredMaps(now);
  return { open: without(once(taken.flatMap(p => mapsOf(p).slice(0, 1))), open), close: without(open, offered).map(m => m.id) };
}
