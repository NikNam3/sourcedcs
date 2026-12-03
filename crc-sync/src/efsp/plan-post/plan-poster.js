'use strict';

// The plan poster (DES-V26 §3.2-3.4, V26-PLAN-1 Task 6): one run reads the Boards (plan-inputs.js), decides
// (plan-decide.js, pure) and applies (plan-apply.js) through the Boards' plan system methods. `reconcile(answer)` takes
// the `flight-plans.dd1801` answer as the SOT client keeps it (`OK` with `value`, maybe `old`; `NONE`; or null): a
// stale or missing answer still purges and reshifts, and never posts, amends or cancels (plan-decide.js). Posting and
// the purge read the wall clock, the Board's times the mission clock (plan-time.js converts). Every write is the system
// path's, audited there. The caller persists and delivers `messages`, one efsp-board-delta per Facility touched.

const { decidePlanActions, isFreshAnswer } = require('./plan-decide');
const { gatherPlanInputs, unlinkDropped } = require('./plan-inputs');
const { createPlanApplier } = require('./plan-apply');

/** A re-route's cancel (plan-decide.js): when the Board refuses it, the pair's post is not applied either. */
const REROUTED = 'PLAN_REROUTED';

/**
 * @param {object} d
 * @param {(facilityId: string) => object|null} d.boardStoreFor
 * @param {() => string[]} d.facilityIds every Facility's id, read per run
 * @param {object} d.flightDataStore
 * @param {{routeField: (field: string) => object|null}} d.routing plan-routing.js's
 * @param {{now: () => number, source: string}} d.clock the mission clock
 * @param {{now: () => number}} d.wallClock
 * @param {{getBaysFor: (positionId: string, facilityId: string) => object[]}} d.bays the facility config's Bay getter
 * @param {(facilityId: string) => number} d.purgeMinOf the Facility's planPurgeMin (facility-schema-plans.js planTimesOf)
 * @param {(facilityId: string, flightDataList: object[]) => object} d.deltaFor the board-delta for a Facility's touched Strips
 * @param {{warn: Function}} d.log
 * @returns {{reconcile: (answer: object|null) => {messages: object[]}, onMissionReset: () => number}}
 */
function createPlanPoster({ boardStoreFor, facilityIds, flightDataStore, routing, clock, wallClock, bays, purgeMinOf, deltaFor, log }) {
  const applier = createPlanApplier({ boardStoreFor, bays, log });

  function reconcile(answer) {
    const wallNow = wallClock.now();
    const missionNow = clock.now();
    const ids = facilityIds();
    const { posted, handMade, handMadeDropped, facilityOf } = gatherPlanInputs({ facilityIds: ids, boardStoreFor, flightDataStore, purgeMinOf, wallNow, missionNow });
    const actions = decidePlanActions({ answer, posted, handMade, handMadeDropped, routeField: routing.routeField, wallNow, missionNow, clockSource: clock.source });
    const plansById = new Map();
    if (isFreshAnswer(answer)) {
      for (const p of answer.value) if (p && typeof p === 'object') plansById.set(p.id, p);
      applier.forget(new Set(plansById.keys()));
    }
    const entries = new Map(posted.map((e) => [e.stripId, e]));
    const touched = new Map(); // facilityId -> Map<flightDataId, flightData>
    const mark = (facilityId) => { if (!touched.has(facilityId)) touched.set(facilityId, new Map()); return touched.get(facilityId); };
    const rerouteRefused = new Set(); // plans whose re-route cancel was refused: their paired post is skipped
    for (const action of actions) {
      if (action.kind === 'post' && rerouteRefused.has(action.plan.id)) continue;
      const done = applier.apply(action, { facilityOf, plansById, entries });
      if (action.kind === 'cancel' && action.reason === REROUTED && !(done && done.result.ok)) {
        const entry = entries.get(action.stripId);
        if (entry) rerouteRefused.add(entry.planRef.planId);
      }
      if (!done || !done.result.ok) continue;
      const { facilityId, result } = done;
      if (!result.touched.length && !result.flightData.length) continue;
      const fds = mark(facilityId);
      for (const fd of result.flightData) if (fd && fd.flightDataId) fds.set(fd.flightDataId, fd);
      if (result.peerFacilityId) mark(result.peerFacilityId);
      // A post's Strip is found by the next action of this run (a re-route's pair needs nothing more).
      if (action.kind === 'post' && result.touched[0]) facilityOf.set(result.touched[0].stripId, facilityId);
    }
    const messages = [];
    for (const [facilityId, fds] of touched) messages.push(deltaFor(facilityId, [...fds.values()]));
    return { messages };
  }

  /** After a mission reset: its drops, and every earlier drop still on a Board, are unlinked from their plans (persisted). */
  function onMissionReset() {
    return unlinkDropped(facilityIds(), boardStoreFor, flightDataStore);
  }

  return { reconcile, onMissionReset };
}

module.exports = { createPlanPoster };
