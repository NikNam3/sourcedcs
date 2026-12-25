'use strict';

// Where a filed plan goes (ADR 0175 §1, ADR 0191 §1; questions.md Q21; V26-PLAN-PICKUPS §4.1, §11 Q1, Q5), over the
// facility directory (src/facility/directory.js). Each step's answer stands; never a first match.
//   1. explicit  a Facility's `planFields` (directory.planFieldsOf: the file's list, else every towered field of the
//                file, Q21) names the departure field (AIM 5-2-3: the Chart Supplement names the facility per airport).
//                Its own towered field: the one CD working it, else its one GC (posting-target.js; Q21, H303: OPS files
//                plans, it works no strips). Any other field: a pickup, to the Facility's one AP, else its one CTR
//                (facility/checks.js refuses a file that would need a choice, so posting never chooses at run time)
//   2. owner     no file names the field: the owner of the airspace over it (field-owner.js; the human's Q1, "as the
//                FAA"). An owner with role AP or CTR receives the pickup itself; any other owner (a tower's Position
//                owning its surface area) hands it to its Facility's one AP, else its one CTR: an IFR clearance off an
//                uncontrolled field comes from approach control or the Center, never from a tower (JO 7110.65 4-3-4;
//                AIM 5-2-3, 5-2-7; supervisor's review, 2026-12-21). No such Position: step 3. `unknown` (mission or
//                areas not known yet): no route, the caller waits; never the catch-all while loading. Several owners:
//                one log line, step 3
//   3. catch-all the Facility whose planFields names "*": its one AP, else its one CTR (a field the mission does not
//                have: ZZZZ, a typo; or nobody's airspace)
// A plan from a ship (ship-departure.js, the human's Q5) is routed nowhere: FACSFAC's, deferred (routePlan, fromShip).
// The post window and the purge are the receiver's `planPostLeadMin` and `planPurgeMin`, 45 and 120 minutes when the
// file names none (ADR 0175 §2; AIM 5-1-13: "a minimum of 2 hours after the proposed departure time"; JO 7210.3 ¶8-1-4:
// the time is a facility setting). Read per call. Rules name roles (ROLES.X), never a Position or Facility id.

const { ROLES } = require('../../facility/roles.js');
const { CATCH_ALL } = require('../../facility/schema-kept.js');
const { postingTarget } = require('../../facility/posting-target.js');

const LEAD_MIN = 45;
const PURGE_MIN = 120;

const NOT_OWNED = Object.freeze({ ownerOf: () => null });
/** The roles that give an IFR clearance off an uncontrolled field themselves (step 2). */
const IFR_ROLES = Object.freeze([ROLES.AP, ROLES.CTR]);

/**
 * @param {object} directory the facility directory
 * @param {{ fieldOwner?: { ownerOf(icao) }, fromShip?: (plan) => boolean, log?: { warn } }} [o] `fieldOwner`
 *   field-owner.js's (none: step 2 answers nobody), `fromShip` ship-departure.js's (none: no plan is a ship's)
 */
function createPlanRouting(directory, { fieldOwner = NOT_OWNED, fromShip = () => false, log = null } = {}) {
  const warned = new Set();

  /** The Facility whose planFields names the field, else null; and the catch-all's. */
  function receiverOf(field) {
    let catchAll = null;
    for (const facilityId of directory.facilityIds()) {
      const fields = directory.planFieldsOf(facilityId);
      if (fields.includes(field)) return { named: facilityId, catchAll: null };
      if (catchAll === null && fields.includes(CATCH_ALL)) catchAll = facilityId;
    }
    return { named: null, catchAll };
  }

  /** A Facility's pickup target: the one its file names, its one AP, else its one CTR (facility/checks.js pickupTargets). */
  function pickupTarget(facilityId) {
    const named = directory.planPickupOf(facilityId);
    if (named !== null) return named;
    const aps = directory.positionsWithRole(ROLES.AP, facilityId);
    if (aps.length) return aps.length === 1 ? aps[0] : null;
    const ctrs = directory.positionsWithRole(ROLES.CTR, facilityId);
    return ctrs.length === 1 ? ctrs[0] : null;
  }

  function pickupAt(facilityId, positionId) {
    return positionId === null ? null : { facilityId, positionId, pickup: true, ...timesOf(facilityId) };
  }

  function targetAt(facilityId, field) {
    const working = directory.positionsOf(facilityId).filter(p => directory.fieldsOf(p).includes(field));
    return postingTarget(working, directory.roleOf).positionId;
  }

  function timesOf(facilityId) {
    const kept = directory.kept(facilityId) ?? {};
    return { leadMin: kept.planPostLeadMin ?? LEAD_MIN, purgeMin: kept.planPurgeMin ?? PURGE_MIN };
  }

  /**
   * @param {string} field a plan's `depAerodrome`
   * @returns {{ facilityId: string, positionId: string, pickup: boolean, leadMin: number, purgeMin: number }|null}
   *   null when no Facility receives the field, its target is not single, or the field's owner is not known yet
   */
  function routeField(field) {
    if (typeof field !== 'string' || !field || field === CATCH_ALL) return null;
    const { named, catchAll } = receiverOf(field);
    if (named !== null) {
      const own = directory.fieldsOfFacility(named).includes(field) && directory.towered(field) === true;
      if (!own) return pickupAt(named, pickupTarget(named));
      const positionId = targetAt(named, field);
      return positionId === null ? null : { facilityId: named, positionId, pickup: false, ...timesOf(named) };
    }
    const owner = fieldOwner.ownerOf(field);
    if (owner === 'unknown') return null;
    if (owner && owner.positionId) {
      const facilityId = directory.facilityOf(owner.positionId);
      if (facilityId !== null) {
        const positionId = IFR_ROLES.includes(directory.roleOf(owner.positionId)) ? owner.positionId : pickupTarget(facilityId);
        if (positionId !== null) return pickupAt(facilityId, positionId);
      }
    }
    if (owner && owner.several && log && !warned.has(field)) {
      warned.add(field);
      log.warn('plan field under several owners: the catch-all receives it', { field, owners: owner.several });
    }
    return catchAll === null ? null : pickupAt(catchAll, pickupTarget(catchAll));
  }

  /** A plan's route: null for a ship's (FACSFAC, deferred), else its departure field's. */
  const routePlan = (plan) => (!plan || fromShip(plan) ? null : routeField(plan.depAerodrome));

  return { routeField, routePlan, fromShip: (plan) => !!plan && fromShip(plan), timesOf,
    facilityOf: (positionId) => directory.facilityOf(positionId) };
}

module.exports = { createPlanRouting, LEAD_MIN, PURGE_MIN };
