'use strict';

// What can be picked on the sign-on map and what is picked (crc-sync docs/superpowers/specs/2026-12-23-ankara-sectors-design.md §8).
// Everything follows from the data: no Facility and no Position is named here, and whether sectors may be held together is
// the server's answer (`efsp-position-draft`), never worked out. Pure: no DOM, no state.
//   Place  { kind: 'AIRSPACE'|'AIRPORT'|'SHIP'|'LIST', facilityId, id, name, at, positions, outlines, layers }
//     AIRSPACE  the Positions whose areas share an outline, from the ground up
//     AIRPORT   a field with the Positions that work it, `at` where the mission has it, else null
//     SHIP      a ship with the Positions that work her, `at` in the middle of the sea she sails in
//     LIST      a Facility's Positions with none of these (no mission, no SOT)
//   A place without an outline and without `at` is on no map: `offMap`, which the column lists.
//   A sector is named by its Position ids (`LTAA15`, its layer `LTAA15L`), never by its number alone: this map shows every Center, and a
//   number is one sector's only inside its own (crc-sync facility/sector-names.js). FIND takes the number too.
//   a pick is `{ <facilityId>: [positionId, ...] }`

const SECTOR = /^([A-Z]{4}\d+)[A-Z]?$/; // a Center's code, the number, the layer
const CODE = /^[A-Z]{4}/;
const outlineKey = (area) => JSON.stringify(area.geometry);
const commonStart = (words) => words.reduce((a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i); });
const byFloor = (a, b) => a.floorFt - b.floorFt;

/** Positions in groups: two are in one when areas of theirs have the same outline. */
function sharingOutlines(positions, areasOf) {
  const groups = [];
  for (const p of positions) {
    const keys = new Set(areasOf(p).map(outlineKey));
    const same = groups.find(g => [...keys].some(k => g.keys.has(k)));
    if (same) { same.positions.push(p); keys.forEach(k => same.keys.add(k)); } else groups.push({ positions: [p], keys });
  }
  return groups.map(g => g.positions);
}

function airspacePlace(facilityId, group, areasOf) {
  const lowest = (p) => Math.min(...areasOf(p).map(a => a.floorFt));
  const positions = [...group].sort((a, b) => lowest(a) - lowest(b));
  const all = positions.flatMap(areasOf);
  const start = commonStart(positions);
  const several = positions.length > 1 && start !== '';
  // A sector of one layer today is named like the others: without its layer.
  const id = several ? start : SECTOR.exec(positions[0])?.[1] ?? positions[0];
  const layers = positions.map((positionId) => {
    const own = areasOf(positionId).sort(byFloor);
    return { positionId, letter: positionId.slice(id.length) || positionId, limits: `${own[0].limits.split('–')[0]}–${own.at(-1).limits.split('–')[1]}` };
  });
  return { kind: 'AIRSPACE', facilityId, id, name: facilityId, at: null, positions, layers, outlines: [...new Map(all.map(a => [outlineKey(a), a.geometry])).values()] };
}

/**
 * @param {{ topology: object[], areas: object[], airports: object[] }} d the snapshot's facilityTopology, the airspace
 *   snapshot's areas, the mission's airports
 * @returns {Place[]} every Position in exactly one
 */
export function placesOf({ topology, areas, airports }) {
  const owned = areas.filter(a => a.kind === 'JURISDICTION' && a.geometry);
  const areasOf = (p) => owned.filter(a => a.owners.includes(p));
  return topology.flatMap(({ facilityId, positions, airports: fields = [], ships = [] }) => {
    const left = new Set(positions.map(p => p.positionId ?? p));
    const take = (ids) => ids.filter(p => left.delete(p));
    const out = [];
    for (const { field, positions: working } of fields) {
      const mine = take(working);
      if (!mine.length) continue;
      const found = airports.find(a => a.icao === field);
      out.push({ kind: 'AIRPORT', facilityId, id: field, name: found?.name ?? facilityId, at: found ? { lat: found.lat, lon: found.lon } : null,
        positions: mine, layers: [], outlines: mine.flatMap(areasOf).map(a => a.geometry) });
    }
    for (const { ship, at, positions: working } of ships) {
      const mine = take(working);
      if (mine.length) out.push({ kind: 'SHIP', facilityId, id: ship, name: facilityId, at, positions: mine, layers: [], outlines: [] });
    }
    for (const group of sharingOutlines([...left].filter(p => areasOf(p).length), areasOf)) out.push(airspacePlace(facilityId, take(group), areasOf));
    if (left.size) out.push({ kind: 'LIST', facilityId, id: facilityId, name: facilityId, at: null, positions: [...left], layers: [], outlines: [] });
    return out;
  });
}

export const offMap = (places) => places.filter(p => !p.at && !(p.kind === 'AIRSPACE' && p.outlines.length));

/** An airspace's Positions from the ground up: `{ positionId, letter, limits }`. */
export const layersOf = (place) => place.layers;

/** The Positions every word of `text` fits: the start of its id, its number, its place, its airport or its Facility. */
export function find(places, text) {
  const words = text.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return places.flatMap(place => place.positions.map((positionId) => {
    const names = [positionId, place.id, place.facilityId, place.name.toUpperCase(), ...(SECTOR.test(positionId) ? [positionId.replace(CODE, '')] : [])];
    return { place, facilityId: place.facilityId, positionId, fits: words.every(w => names.some(n => n.startsWith(w))) };
  })).filter(f => f.fits).map(({ fits, ...f }) => f);
}

/**
 * The picks of one Facility after a click on `positions`. `answer` is the server's `{ addable, droppable }` for `picked`, null where
 * anything goes. Leaving out several at once is asked of the server afterwards: together they may go where one alone may not.
 */
export function toggle(picked, positions, answer) {
  const missing = positions.filter(p => !picked.includes(p));
  if (missing.length) return !answer || missing.some(p => answer.addable.includes(p)) ? [...picked, ...missing] : picked;
  if (answer && positions.length === 1 && !answer.droppable.includes(positions[0])) return picked;
  return picked.filter(p => !positions.includes(p));
}

const same = (a, b) => a.length === b.length && a.every(p => b.includes(p));

/** What has to be declared to come from `signedOn` to `draft` (both picks). */
export function changesOf(signedOn, draft) {
  return [...new Set([...Object.keys(signedOn), ...Object.keys(draft)])]
    .map(facilityId => ({ facilityId, from: signedOn[facilityId] ?? [], signedOn: draft[facilityId] ?? [] }))
    .filter(c => !same(c.from, c.signedOn)).map(({ facilityId, signedOn: now }) => ({ facilityId, signedOn: [...now] }));
}

/** The last session's picks, without a Position somebody else holds or that there is none of any more. */
export function startDraft(last, positions, selfId) {
  const free = (facilityId, id) => positions.some(p => p.facilityId === facilityId && p.positionId === id && (!p.primary || p.primary.controllerId === selfId));
  return Object.fromEntries(Object.entries(last ?? {}).map(([f, ids]) => [f, ids.filter(id => free(f, id))]).filter(([, ids]) => ids.length));
}
