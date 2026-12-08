'use strict';

// What a fresh SOT answer does to a live flight linked to its plan (ADR 0175 §4, §8; H193; questions.md Q39;
// STATE-MODEL-PLAN-S2 Task 11). "Touched" is "the flight has a controller item" (Q39: ADR 0175's "pinned").
//   plan fact FILED
//     the plan gone from the answer    end PLAN_GONE, touched or not (ADR 0175 §4: "a cancellation drops a PROPOSED or
//                                      PENDING_CLEARANCE Strip, pinned or not"; H193: "cancelled even mid-edit"). The
//                                      brief's "else planNote CANCELLED" is kept for a plan ATC holds (below).
//     untouched, the plan now departs from a field another Facility receives as its own (a re-route, §8), or under
//                                      another callsign (the record's callsign is its identity and no entry renames
//                                      it): `repost`, the end REROUTED and the post in one decision (plan-link.js)
//     untouched, any other amend       nothing: the filed cache already holds it (ADR 0175 §4: the amend "updates its
//                                      filed data")
//     touched                          `note`: CHANGED for another version than the one worked (notes.js)
//   plan fact ACTIVE or AWAITING_CANCEL `note`: an amend that came before the SOT had our `active`, or the plan gone
//                                      (its date expired): CHANGED or CANCELLED until a controller entry acknowledges it
//   any other plan state               nothing (the plan is closed, cancelled or purged with ATC)
// Pure.

const { callsignOf } = require('../../flight/engine/callsigns.js');

const OPEN = Object.freeze(['ACTIVE', 'AWAITING_CANCEL']);

/**
 * @param {{ flight, entry: { plan, gone }|null, touched: boolean, routing }} q `entry` null: never in an answer
 * @returns {{ kind: 'end', reason: 'PLAN_GONE' } | { kind: 'repost' } | { kind: 'note' } | null}
 */
function linkedAction({ flight, entry, touched, routing }) {
  const state = flight.facts.plan.state;
  const gone = !entry || entry.gone;
  if (OPEN.includes(state)) return { kind: 'note' };
  if (state !== 'FILED') return null;
  if (gone) return { kind: 'end', reason: 'PLAN_GONE' };
  if (touched) return { kind: 'note' };
  const route = routing.routeField(entry.plan.depAerodrome);
  const here = routing.facilityOf(flight.facts.control.values.holder);
  const moved = !!route && !route.pickup && route.facilityId !== here;
  const renamed = callsignOf(entry.plan.aircraftId) !== flight.callsign;
  return moved || renamed ? { kind: 'repost' } : null;
}

module.exports = { linkedAction };
