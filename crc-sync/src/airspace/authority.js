'use strict';

// Who acts for an area (docs/wip/DES-AIRSPACE.md §3.2, H298, H302, H306): the Positions the area itself names, never one by its role.
// A booked area is changed by its using and its controlling Position, both everything (14 CFR 73.15, 73.17: the using agency
// schedules it, the controlling agency has it while it is not in use); what they agreed is landline talk. Who lets a flight in from
// the panel is the same as who may type ENT (flight/airspace-reads.js agenciesOf): for a prohibited area its using Position alone.

const { isBookable, entryRule } = require('./kinds.js');
const { agenciesOf } = require('../flight/airspace-reads.js');

/** @returns {string[]} the Positions that change `area`, the using one first */
const changers = (area) => agenciesOf('BLOCK', area);

/** May a session with `hats` change `area` (book it, make it hot or cold, change its blocks, times and booked callsigns)? */
const mayChange = (area, hats) => isBookable(area) && hats.some(h => changers(area).includes(h));

/** The hat of `hats` that lets a flight into `area` from its row, or null: an agency of a booked or a prohibited area. */
function lettingInHat(area, hats) {
  const who = agenciesOf(entryRule(area), area) ?? [];
  return hats.find(h => who.includes(h)) ?? null;
}

module.exports = { changers, mayChange, lettingInHat };
