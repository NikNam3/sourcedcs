'use strict';

// A posted flight plan's link on its flight data and its note on the Strip (DES-V26 §3.3, V26-PLAN-1 Task 4).
//   flightData.planRef = { planId, aircraftId, realDepUtc, stripId, pinned, lastEditWall, rerouted, noted, acked }
//     pinned        a controller changed P-time or filed data: the plan no longer reshifts or overwrites a field
//     lastEditWall  wall ms of that controller's last such edit (a purge waits while a controller works the Strip)
//     rerouted      the Strip was dropped because its plan moved to another Facility (retireForPlan PLAN_REROUTED): it
//                   no longer counts as the plan's posted Strip (plan-post/plan-decide.js)
//     noted         the plan version the open note was raised for, or null
//     acked         the plan version a controller acknowledged with a Block edit that cleared the note
//                   (board/ops/set-block.js), or null: the note is raised again only for a plan that differs from it
//   A plan version is { realDepUtc, aircraftId, amendedAt, gone } (plan-post/plan-version.js); `gone` for a plan cancelled.
//   strip.planNote = 'CHANGED' | 'CANCELLED' | null: the filed plan changed or went after the Strip was cleared.
// A leaf: it requires nothing. flight-data-store.js, board/plan-system.js and board/ops/set-block.js read it.

const PLAN_NOTES = Object.freeze(['CHANGED', 'CANCELLED']);

/** The actor of every plan write (board/plan-system.js) and how the poster tells a system write from a controller's. */
const SYSTEM_ACTOR = 'system';

/** The states a posted Strip may still be amended or removed in by its plan (DES-V26 §3.3). */
const PLAN_OWNED_STATES = Object.freeze(['PROPOSED', 'PENDING_CLEARANCE']);

/** The flight data paths a plan seeds (flight-plan-lookup.js toPostedSeed): a controller's edit of one pins the plan. */
const PLAN_SEEDED_PATHS = Object.freeze([
  'identity.callsign', 'identity.flightSize', 'identity.aircraftType', 'identity.wakeCategory',
]);

/** The keys of a plan version (planRef.noted, planRef.acked). */
const PLAN_VERSION_KEYS = Object.freeze(['realDepUtc', 'aircraftId', 'amendedAt', 'gone']);
/** The version of a plan that is gone (cancelled). */
const GONE_VERSION = Object.freeze({ realDepUtc: null, aircraftId: null, amendedAt: null, gone: true });

/** A plan version with exactly its keys, or null. */
function planVersionKeys(v) {
  if (!v || typeof v !== 'object') return null;
  return { realDepUtc: v.realDepUtc ?? null, aircraftId: v.aircraftId ?? null, amendedAt: v.amendedAt ?? null, gone: v.gone === true };
}

/** Whether two plan versions are the same plan as filed; null is no version and never the same. */
function sameVersion(a, b) {
  return !!a && !!b && PLAN_VERSION_KEYS.every((k) => (a[k] ?? null) === (b[k] ?? null));
}

/** A planRef with exactly its keys; unknown keys are dropped. */
function planRefOf(r) {
  return {
    planId: r.planId ?? null,
    aircraftId: r.aircraftId ?? null,
    realDepUtc: r.realDepUtc ?? null,
    stripId: r.stripId ?? null,
    pinned: r.pinned === true,
    lastEditWall: r.lastEditWall ?? null,
    rerouted: r.rerouted === true,
    noted: planVersionKeys(r.noted),
    acked: planVersionKeys(r.acked),
  };
}

/**
 * Whether a controller's SetBlock to `target` (block-map.js's) changes P-time or filed data. Every `filed.*` path counts
 * (Block 6 is the P-time), and so do the identity fields the plan seeds and Block 3 (aircraft data).
 */
function pinsPlan(target) {
  if (!target) return false;
  if (target.kind === 'aircraft-data') return true;
  if (target.kind !== 'flightData' || typeof target.path !== 'string') return false;
  return target.path.startsWith('filed.') || PLAN_SEEDED_PATHS.includes(target.path);
}

/** A client seed without the system-only keys (a client CreateStrip never carries a plan link). */
function withoutPlanKeys(seed) {
  if (!seed || typeof seed !== 'object') return seed;
  const rest = { ...seed };
  delete rest.planRef;
  delete rest.flightPlanDepartureUtc;
  return rest;
}

module.exports = {
  SYSTEM_ACTOR, PLAN_NOTES, PLAN_OWNED_STATES, PLAN_SEEDED_PATHS, PLAN_VERSION_KEYS, GONE_VERSION,
  planRefOf, planVersionKeys, sameVersion, pinsPlan, withoutPlanKeys,
};
