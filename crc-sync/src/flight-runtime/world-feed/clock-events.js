'use strict';

// World events from the clock (STATE-MODEL-PLAN-S2 Task 10; questions.md Q15, Q27, Q29). The tick (ticker.js) runs
// them in this order, after the track events: the void times, the store's recheck (triggers and voids, Q29), the H189
// revert (Q33), then the records nobody works any more.
//   voidInputs   a RELEASED clearance whose void time has passed while the flight is on the ground: `clearance
//                voidPassed` (4-3-4 f note); airborne, the release was used and the void time binds no more
//   noParty      DES §5.1: "the record ends when no Facility is a party any more" and nothing is pending. An ACTIVE flight
//                with no party Position (visibility.js partiesOf, less the Positions of a Facility that dismissed it:
//                Q27), no open request (DES §5.4: the requests are what is pending) and control not held, for
//                NO_PARTY_MS of mission time, ends with reason NO_PARTY (local: 60 s, so a hand-off in flight never
//                ends it): a landed and parked flight its tower dismissed, a flight that left every area, a MARSA pair
//                or a formation released to an outside agency. A relation is no work by itself (end review R3a I2,
//                narrowing H259): one with a Position party makes that Position a party, one with only flight parties
//                (MARSA, formation, visual separation, follow) keeps nobody working the flight, and the end ends it
//                through its module's onFlightEnded step (engine/end.js). A party, a request or control held starts
//                the count again.

const { GROUND } = require('../../flight/facts/surface-values.js');
const { partiesOf, openRequestsOn } = require('../../flight/visibility.js');

const NO_PARTY_MS = 60000;

const activeFlights = (world) => Object.values(world.flights).filter(f => f.life.state === 'ACTIVE');

/** @returns {object[]} the `voidPassed` world inputs due at mission time `now` */
function voidInputs(world, now) {
  return activeFlights(world).filter((fl) => {
    const c = fl.facts.clearance;
    return c?.state === 'RELEASED' && Number.isFinite(c.values.voidAt) && now >= c.values.voidAt
      && GROUND.includes(fl.facts.surface?.state);
  }).map(fl => ({ source: 'world', subjectId: fl.id, fact: 'clearance', kind: 'voidPassed', args: {} }));
}

/** The flight is still someone's work: an open request, control held, a party not dismissed (see the head). */
function worked(world, fl, views, lookups) {
  if (openRequestsOn(world, fl.id).length > 0 || fl.facts.control.state !== 'NONE') return true;
  const dismissed = (pos) => views[lookups.facilityOf(pos)]?.[fl.id]?.dismissed === true;
  return partiesOf(world, fl.id, { lookups }).some(pos => !dismissed(pos));
}

/** The count of each unworked flight's time, kept in memory (a restart counts again). */
function createNoParty() {
  const since = new Map(); // flightId -> mission ms first seen unworked

  /**
   * @param {object} world
   * @param {object} views the store's view marks `{ [facilityId]: { [flightId]: marks } }`
   * @param {object} lookups
   * @param {number} now mission time
   * @returns {string[]} the flights unworked for NO_PARTY_MS
   */
  function due(world, views, lookups, now) {
    const out = [];
    const seen = new Set();
    for (const fl of activeFlights(world)) {
      if (worked(world, fl, views, lookups)) continue;
      seen.add(fl.id);
      const start = since.get(fl.id) ?? now;
      since.set(fl.id, start);
      if (now - start >= NO_PARTY_MS) out.push(fl.id);
    }
    for (const id of [...since.keys()]) if (!seen.has(id)) since.delete(id);
    return out;
  }

  return { due };
}

module.exports = { voidInputs, createNoParty, NO_PARTY_MS };
