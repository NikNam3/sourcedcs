'use strict';

// The marshal stack of a ship (CV NATOPS 6.2, 6.3, 6.4.1): who holds at which level, and what MARSHAL is proposed for those that have none. Pure.
//   levelIn(world, aircraft)     its level when that is one of the stack in her Case, hundreds of feet, else null: what it flew in at is none
//   angelsFor(world, ship)       { aircraft id: hundreds of feet }   for each that waits without one, the lowest nobody else has
//   approachesFor(world, ship, times)   { aircraft id: 'A' | 'B' }   for each that waits without one, by turns in the order they come down;
//                                `times`: proposals.js approachTimes. None in Case I

const { LIMITS } = require('./limits.js');
const { caseOf } = require('./reads.js');
const { waiting } = require('./waiting.js');
const { flightOfShipAircraft } = require('../ship-aircraft/reads.js');
const { assignedLevel } = require('../read-subject.js');

const THOUSAND = 10;
const { lowest, places } = LIMITS.stack;
const byId = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });

const lowestIn = (world, ship) => (caseOf(world, ship) === 1 ? lowest.caseOne : lowest.other);

function levelIn(world, aircraft) {
  const level = assignedLevel(flightOfShipAircraft(world, aircraft.id)?.facts.vertical.values), least = lowestIn(world, aircraft.ship);
  return level && level.lo >= least && level.lo < least + places * THOUSAND ? level.lo : null;
}

/** Those that hold in the stack: one cleared into the zone has no place in it. */
const holding = (world, ship) => waiting(world, ship).filter(a => !a.facts.recovery.values.zone).sort(byId);

function angelsFor(world, ship) {
  const all = holding(world, ship), taken = new Set(all.map(a => levelIn(world, a)));
  let next = lowestIn(world, ship);
  return Object.fromEntries(all.filter(a => levelIn(world, a) === null && flightOfShipAircraft(world, a.id)).map((a) => {
    while (taken.has(next)) next += THOUSAND;
    taken.add(next);
    return [a.id, next];
  }));
}

function approachesFor(world, ship, times) {
  if (caseOf(world, ship) === 1) return {};
  const at = (a) => times[a.id] ?? a.facts.recovery.values.approachAt ?? Infinity;
  const proposed = {};
  let last = 'B';
  for (const a of holding(world, ship).sort((p, q) => at(p) - at(q) || byId(p, q))) {
    const { approach } = a.facts.recovery.values;
    last = approach ?? (last === 'A' ? 'B' : 'A');
    if (approach === null) proposed[a.id] = last;
  }
  return proposed;
}

module.exports = { levelIn, angelsFor, approachesFor };
