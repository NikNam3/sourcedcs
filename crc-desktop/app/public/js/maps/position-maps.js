'use strict';

// Which maps the held Positions work on (docs/adr/0201). crc-sync says it per Position (facility-topology.js mapsOf); this says what is
// offered, and what opens and closes when the Positions change. Pure.

import { facilityOfPosition, mapsOf } from '../panels/efsp/facility-topology.js';
import { isFacilityType } from './map-types.js';
import { mapParams, MAX_MAPS, sameMap } from './saved-maps.js';

const without = (list, others) => list.filter(m => !others.some(o => sameMap(o, m)));
const once = (list) => list.filter((m, i) => list.findIndex(o => sameMap(o, m)) === i);

/** A Position's maps; one of a type each Facility has its own of is its Facility's. */
const workedAt = (positionId) => mapsOf(positionId).map(m => (isFacilityType(m.type) ? { ...m, facility: facilityOfPosition(positionId) } : m));

/** @param {string[]} positions @returns {{ type: string, field?: string, facility?: string }[]} what may be opened, each once */
export const offeredMaps = (positions) => once(positions.flatMap(workedAt));

/** A map that names no Facility, as those saved by 2.9.0 do, is the one Facility's the held Positions have such a map for. With several nobody can say. */
export function withFacility(map, positions) {
  if (map.facility || !isFacilityType(map.type)) return map;
  const its = offeredMaps(positions).filter(m => m.type === map.type);
  return its.length === 1 ? { ...map, facility: its[0].facility } : map;
}

/**
 * The rows of the PANELS panel: one per map the held Positions work on, and per other map that is open. With no Position held, those that
 * were there before stay, so a map closed by its row can be opened by it again.
 * @param {object[]} before the rows until now @returns {{ type: string, field?: string, facility?: string }[]}
 */
export const rowMaps = (before, positions, open) => once([...(positions.length ? offeredMaps(positions) : before), ...open])
  .map(({ type, field, facility }) => mapParams({ type, field, facility }));

/**
 * The numbers a row has beside its slider while its map is open: every copy but the first, and one more to open. The first has one only
 * while it is the one that is closed.
 * @param {object} map @param {{ copy: number }[]} open the maps that are open @returns {{ copy: number, open: boolean }[]}
 */
export function copiesOf(map, open) {
  const taken = open.filter(o => sameMap(o, map)).map(o => o.copy);
  if (!taken.length) return [];
  return Array.from({ length: Math.min(Math.max(...taken) + 1, MAX_MAPS) }, (_, i) => ({ copy: i + 1, open: taken.includes(i + 1) }))
    .filter(c => c.copy > 1 || !c.open);
}

/**
 * @param {string[]} before the Positions held until now @param {string[]} now
 * @param {{ id: string, type: string, field?: string, facility?: string }[]} open the maps that are open
 * @returns {{ open: { type: string, field?: string, facility?: string }[], close: string[] }} the first map of each Position just taken, unless it is open; and
 *   every open map none of the Positions works on. With the same Positions, or none, nothing changes: a map left open is there again after a reconnect
 */
export function mapsAfter(before, now, open) {
  const same = now.length === before.length && now.every(p => before.includes(p));
  if (!now.length || same) return { open: [], close: [] };
  const taken = now.filter(p => !before.includes(p));
  const offered = offeredMaps(now);
  return { open: without(once(taken.flatMap(p => workedAt(p).slice(0, 1))), open), close: without(open, offered).map(m => m.id) };
}
