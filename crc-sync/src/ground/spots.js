'use strict';

// A free parking place for an aircraft (docs/adr/0221): one of DCS's it fits into with nobody and nothing in it and nobody on the way to it. Pure.
//   - the smallest that fits, so a fighter does not take a tanker's; of those the one with the shortest way (`metersTo`)
//   - never one in a shelter or hangar: a way out that is not straight along it ends in its wall (F-16, 2026-12-27)
//   - an aircraft of a type whose size is not known gets none

const { distance } = require('./geometry.js');

const TAKEN_M = 25;   // from its middle: one that stands there, or so near that nobody fits beside it
const MARGIN_M = 1;
const CLEAR_M = 2;    // between it and a thing beside it
const MOST_LOOKED_AT = 12; // working out a way takes milliseconds

const fits = (spot, { lengthM, spanM }) => spot.widthM + MARGIN_M >= spanM && spot.lengthM + MARGIN_M >= lengthM;
const isBlocked = (spot, things, size) => things.some(t => distance(t, spot) < (size.spanM + t.spanM) / 2 + CLEAR_M);
const isTaken = (spot, places, size) => places.some(p => distance(p, spot) < Math.max(TAKEN_M, (size.spanM + (p.spanM ?? 0)) / 2));

/**
 * @param {object} net network.js's @param {{ lengthM: number, spanM: number }|null} size the aircraft's
 * @param {{ places: { x, y, spanM? }[], things?: { x, y, spanM }[], kept: number[], metersTo?: (spot) => number|null }} q `places` where aircraft stand,
 *   `things` what else stands there, `kept` the ids others are on
 *   their way to; `metersTo` null: there is no way
 * @returns {object|null} the spot
 */
function freeSpot(net, size, { places, things = [], kept, metersTo = () => 0 }) {
  const free = openSpots(net, size, { places, things, kept });
  const area = (s) => s.widthM * s.lengthM;
  free.sort((a, b) => area(a) - area(b) || a.id - b.id);
  for (const group of groupsOf(free, area)) {
    const reached = group.slice(0, MOST_LOOKED_AT).map(s => ({ s, m: metersTo(s) })).filter(({ m }) => m !== null);
    if (reached.length) return reached.reduce((a, b) => (b.m < a.m ? b : a)).s;
  }
  return null;
}

/** All it could stand in, whatever the way there. */
const openSpots = (net, size, { places, things = [], kept }) => (!size ? []
  : net.spots.filter(s => !s.isShelter && fits(s, size) && !kept.includes(s.id) && !isTaken(s, places, size) && !isBlocked(s, things, size)));

function groupsOf(list, keyOf) {
  const groups = new Map();
  for (const it of list) groups.set(keyOf(it), [...(groups.get(keyOf(it)) ?? []), it]);
  return [...groups.values()];
}

module.exports = { freeSpot, openSpots, isTaken, fits };
