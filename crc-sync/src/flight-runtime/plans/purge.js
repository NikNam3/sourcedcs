'use strict';

// The purge of a posted plan never activated (AIM 5-1-13: "a minimum of 2 hours after the proposed departure time";
// JO 7210.3 ¶8-1-4; ADR 0175 §6, I3; questions.md Q40; STATE-MODEL-PLAN-S2 Task 11). A flight is purged when:
//   - it is ACTIVE, its plan fact FILED, and posting made it (its link is not `consumed`: a hand-made flight, adopted or
//     not, is never purged, ADR 0175 §6, Q40);
//   - the wall clock is `planPurgeMin` (its holder's Facility, routing.js) past the plan's real P-time (plan-time.js;
//     the SOT's latest data, a changed depTime re-arms it);
//   - no controller item on it is newer than 5 minutes in mission time (ADR 0175 §6 EDIT_GRACE_MS; Q39: the edit grace
//     reads the newest controller item's `at`).
// The purge is the world end PURGED (engine/end.js, Q15): the plan FILED -> PURGED and the life ENDED in one item, so
// the outbox sends `purged`. It needs no fresh SOT answer (a stale one still purges). Pure.

const { realDepartureMs } = require('../../efsp/plan-post/plan-time.js');

const MIN = 60000;
const EDIT_GRACE_MS = 5 * MIN;

/**
 * @param {{ flight, link, entry: { plan }|null, routing, wallNow: number, missionNow: number,
 *           lastControllerAt: number|null }} q
 * @returns {boolean}
 */
function purgeDue({ flight, link, entry, routing, wallNow, missionNow, lastControllerAt }) {
  if (flight.life.state !== 'ACTIVE' || flight.facts.plan.state !== 'FILED') return false;
  if (!link || link.flightId !== flight.id || link.consumed || !entry) return false;
  if (lastControllerAt !== null && missionNow - lastControllerAt < EDIT_GRACE_MS) return false;
  const realDepMs = realDepartureMs(entry.plan);
  const facilityId = routing.facilityOf(flight.facts.control.values.holder);
  if (realDepMs === null || facilityId === null) return false;
  return wallNow >= realDepMs + routing.timesOf(facilityId).purgeMin * MIN;
}

module.exports = { purgeDue, EDIT_GRACE_MS };
