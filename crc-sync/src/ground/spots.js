'use strict';

// A free parking place for an aircraft (docs/adr/0221): one of DCS's it fits into with nobody in it and nobody on the way to it. Pure.
//   - the smallest that fits, so a fighter does not take a tanker's; of those the one with the shortest way (`metersTo`), never a shelter
//     unless nothing else is left
//   - an aircraft of a type whose size is not known gets none

const { distance } = require('./geometry.js');

const TAKEN_M = 25;   // from its middle: one that stands there, or so near that nobody fits beside it
const MARGIN_M = 1;
const MOST_LOOKED_AT = 12; // working out a way takes milliseconds

const fits = (spot, { lengthM, spanM }) => spot.widthM + MARGIN_M >= spanM && spot.lengthM + MARGIN_M >= lengthM;
const isTaken = (spot, places, size) => places.some(p => distance(p, spot) < Math.max(TAKEN_M, (size.spanM + (p.spanM ?? 0)) / 2));

/**
 * @param {object} net network.js's @param {{ lengthM: number, spanM: number }|null} size the aircraft's
 * @param {{ places: { x, y, spanM? }[], kept: number[], metersTo?: (spot) => number|null }} q `places` where aircraft stand, `kept` the ids others are on
 *   their way to; `metersTo` null: there is no way
 * @returns {object|null} the spot
 */
function freeSpot(net, size, { places, kept, metersTo = () => 0 }) {
  if (!size) return null;
  const free = net.spots.filter(s => fits(s, size) && !kept.includes(s.id) && !isTaken(s, places, size));
  const area = (s) => s.widthM * s.lengthM;
  free.sort((a, b) => Number(a.isShelter) - Number(b.isShelter) || area(a) - area(b) || a.id - b.id);
  for (const group of groupsOf(free, s => `${s.isShelter} ${area(s)}`)) {
    const reached = group.slice(0, MOST_LOOKED_AT).map(s => ({ s, m: metersTo(s) })).filter(({ m }) => m !== null);
    if (reached.length) return reached.reduce((a, b) => (b.m < a.m ? b : a)).s;
  }
  return null;
}

function groupsOf(list, keyOf) {
  const groups = new Map();
  for (const it of list) groups.set(keyOf(it), [...(groups.get(keyOf(it)) ?? []), it]);
  return [...groups.values()];
}

module.exports = { freeSpot, fits };
