'use strict';

// Applies plan-decide.js's actions to the Boards through their plan system methods (board/plan-system.js), DES-V26
// §3.2-3.3. Never throws for a refusal:
//   - post: OPS posts PROPOSED, CD PENDING_CLEARANCE, in the receiving Position's Bay whose `impliesState` is that state,
//     on its first Rack (never a fallback Bay). No such Bay, or a refused post (no Bays at the Facility, the code pool
//     empty), is logged once per plan and reason and tried again next run.
//   - amend: a value setField refused is remembered per (plan, path, value) and not written again until the plan's
//     value changes; a new type carries the plan's wake in the same amend (writing the type alone re-derives the wake).
//   - cancel: PLAN_CANCELLED, or the action's reason (PLAN_REROUTED); purge: PLAN_PURGED; reshift.
//   - note: with the plan version it is raised for (plan-version.js), which a controller's Block edit acknowledges.
//   - skip: a plan past its time that never posted, logged once per plan ("plan <id> skipped: its time has passed").
// Remembers, in memory only, the plans it warned about and the values refused; `forget` drops plans no longer filed.

const { ROLES } = require('../authority/roles');
const { toPostedSeed } = require('../flight-plan-lookup');
const { planValuesOf, CONTROLLER_ENTERED } = require('./plan-fields');
const { planVersionOf } = require('./plan-version');

const STATE_OF_ROLE = Object.freeze({ [ROLES.OPS]: 'PROPOSED', [ROLES.CD]: 'PENDING_CLEARANCE' });
const TYPE = 'identity.aircraftType';
const WAKE = 'identity.wakeCategory';

/**
 * @param {object} d
 * @param {(facilityId: string) => object|null} d.boardStoreFor
 * @param {{getBaysFor: (positionId: string, facilityId: string) => object[]}} d.bays
 * @param {{warn: Function}} d.log
 */
function createPlanApplier({ boardStoreFor, bays, log }) {
  const warned = new Map();      // planId -> Set<reason> its post was skipped and logged for
  const refused = new Map();     // planId -> Map<path, JSON value> setField refused

  function warnOnce(planId, reason, message, ctx) {
    if (!warned.has(planId)) warned.set(planId, new Set());
    const reasons = warned.get(planId);
    if (reasons.has(reason)) return;
    reasons.add(reason);
    log.warn(message, { planId, reason, ...ctx });
  }

  function post({ plan, route, realDepMs, missionDepMs }) {
    const { facilityId, positionId, role } = route;
    const state = STATE_OF_ROLE[role];
    const bay = state ? (bays.getBaysFor(positionId, facilityId) || []).find((b) => b.impliesState === state) : null;
    if (!bay || !Array.isArray(bay.rackIds) || !bay.rackIds.length) {
      warnOnce(plan.id, 'NO_BAY', 'filed plan not posted: the receiving Position has no Bay for the state', { facilityId, positionId, state: state || null });
      return null;
    }
    const board = boardStoreFor(facilityId);
    if (!board) {
      warnOnce(plan.id, 'NO_BOARD', 'filed plan not posted: the receiving Facility has no Board', { facilityId, positionId });
      return null;
    }
    const r = board.postPlan({
      positionId, bayId: bay.bayId, rackId: bay.rackIds[0], initialState: state,
      seed: toPostedSeed(plan, missionDepMs),
      planRef: { planId: plan.id, aircraftId: plan.aircraftId ?? null, realDepUtc: realDepMs },
    });
    if (!r.ok) {
      warnOnce(plan.id, r.reason || 'REFUSED', 'filed plan not posted: the Board refused it', { facilityId, positionId, detail: r.detail });
      return null;
    }
    warned.delete(plan.id);
    return { facilityId, result: r };
  }

  /** The changes still worth writing: not a value refused before; a new type brings the plan's wake. */
  function amendChanges(action, plan, provenance) {
    const planId = action.planRef.planId;
    const before = refused.get(planId);
    const changes = {};
    for (const [path, value] of Object.entries(action.changes || {})) {
      if (before && before.get(path) === JSON.stringify(value)) continue;
      changes[path] = value;
    }
    if (TYPE in changes && plan && (provenance || {})[WAKE] !== CONTROLLER_ENTERED) {
      const wake = planValuesOf(plan)[WAKE];
      delete changes[WAKE];
      if (wake !== undefined) changes[WAKE] = wake; // after the type, so the type's derived wake is overwritten
    }
    return changes;
  }

  function amend(board, action, plan, entry) {
    const planId = action.planRef.planId;
    const changes = amendChanges(action, plan, entry && entry.provenance);
    const r = board.amendPlan(action.stripId, changes, action.planRef);
    for (const { path } of r.refused || []) {
      if (!refused.has(planId)) refused.set(planId, new Map());
      refused.get(planId).set(path, JSON.stringify(changes[path]));
    }
    return r;
  }

  /** The plan version a note is raised for (plan-version.js): the plan as filed now, or gone. */
  function noteVersion(action, plansById, entries) {
    const entry = entries.get(action.stripId);
    const plan = action.note === 'CANCELLED' || !entry ? null : plansById.get(entry.planRef.planId);
    return planVersionOf(plan || null);
  }

  /**
   * @param {object} action a plan-decide.js action
   * @param {{facilityOf: Map<string,string>, plansById: Map<*, object>, entries: Map<string, object>}} at
   * @returns {{facilityId: string, result: object}|null} the Board written and its answer, or null
   */
  function apply(action, { facilityOf, plansById, entries }) {
    if (action.kind === 'post') return post(action);
    if (action.kind === 'skip') {
      warnOnce(action.planId, action.reason, `plan ${action.planId} skipped: its time has passed`, {});
      return null;
    }
    const facilityId = facilityOf.get(action.stripId);
    const board = facilityId ? boardStoreFor(facilityId) : null;
    if (!board) return null;
    let r;
    switch (action.kind) {
      case 'amend': r = amend(board, action, plansById.get(action.planRef.planId), entries.get(action.stripId)); break;
      case 'note': r = board.setPlanNote(action.stripId, action.note, noteVersion(action, plansById, entries)); break;
      case 'cancel': r = board.retireForPlan(action.stripId, action.reason || 'PLAN_CANCELLED'); break;
      case 'purge': r = board.retireForPlan(action.stripId, 'PLAN_PURGED'); break;
      case 'reshift': r = board.reshiftPlan(action.stripId, action.missionDepMs); break;
      default: return null;
    }
    if (!r.ok) log.warn('filed plan action refused', { kind: action.kind, stripId: action.stripId, facilityId, reason: r.reason, detail: r.detail });
    return { facilityId, result: r };
  }

  /** Drops what is remembered for plans no longer filed (a fresh answer's ids). */
  function forget(filedIds) {
    for (const id of [...warned.keys()]) if (!filedIds.has(id)) warned.delete(id);
    for (const id of [...refused.keys()]) if (!filedIds.has(id)) refused.delete(id);
  }

  return { apply, forget };
}

module.exports = { createPlanApplier };
