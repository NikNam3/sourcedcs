'use strict';

// One controller's sectors hang together (docs/superpowers/specs/2026-12-23-ankara-sectors-design.md §6, §7): `combines` is
// the Facility's `combinesWith` (facility/schema-combines.js), null where it has no such rule. A Position the key does not
// name has no rule either: it is held with anything. Pure.

/** The held Positions the rule covers, in parts that hang together, each part and the parts in the order held. */
function partsOf(combines, positions) {
  const left = new Set(positions.filter(p => combines && Object.hasOwn(combines, p)));
  const parts = [];
  for (const first of [...left]) {
    if (!left.delete(first)) continue;
    const part = new Set([first]);
    for (const at of part) for (const next of combines[at]) if (left.delete(next)) part.add(next);
    parts.push(positions.filter(p => part.has(p)));
  }
  return parts;
}

/** @param {object|null} combines @param {string[]} positions @returns {boolean} */
const isConnected = (combines, positions) => partsOf(combines, positions).length <= 1;

/**
 * What must go along when `given` leave `held`: every part but the largest; of equal ones the first held stays.
 * @returns {string[]} in the order held
 */
function cutOff(combines, held, given) {
  const parts = partsOf(combines, held.filter(p => !given.includes(p)));
  const stays = parts.reduce((best, part) => (best && best.length >= part.length ? best : part), null);
  const goes = new Set(parts.filter(part => part !== stays).flat());
  return held.filter(p => goes.has(p));
}

module.exports = { isConnected, cutOff };
