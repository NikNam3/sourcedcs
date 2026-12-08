'use strict';

// Where a filed plan goes (ADR 0175 §1; questions.md Q21; STATE-MODEL-PLAN-S2 Task 11), over the facility directory
// (src/facility/directory.js). It replaces src/efsp/plan-post/plan-routing.js, which read an old-format key and took the
// first OPS or CD.
//   receiver   the Facility whose `planFields` (directory.planFieldsOf: the file's list, else every towered field of
//              the file, Q21) names the departure field, else the one naming "*" (start-up allows one of each at most,
//              facility/checks.js)
//   own field  the field is one of that Facility's `fields` and towered: the plan posts to the one Position with role
//              OPS whose `fieldsOf` holds the field, else the one with role CD (Q21; facility/checks.js refuses a
//              towered field with two or none, so posting never chooses at run time)
//   pickup     any other field (DES-V26 §4, not built): routed, not posted, no target Position (never a first match)
// The post window and the purge are the receiver's `planPostLeadMin` and `planPurgeMin`, 45 and 120 minutes when the
// file names none (ADR 0175 §2; AIM 5-1-13: "a minimum of 2 hours after the proposed departure time"; JO 7210.3 ¶8-1-4:
// the time is a facility setting). Read per call. Rules name roles (ROLES.X), never a Position or Facility id.

const { ROLES } = require('../../efsp/authority/roles.js');
const { CATCH_ALL } = require('../../facility/schema-kept.js');

const LEAD_MIN = 45;
const PURGE_MIN = 120;

/** @param {object} directory the facility directory */
function createPlanRouting(directory) {
  function receiverOf(field) {
    let catchAll = null;
    for (const facilityId of directory.facilityIds()) {
      const fields = directory.planFieldsOf(facilityId);
      if (fields.includes(field)) return facilityId;
      if (catchAll === null && fields.includes(CATCH_ALL)) catchAll = facilityId;
    }
    return catchAll;
  }

  const one = (list) => (list.length === 1 ? list[0] : null);

  function targetAt(facilityId, field) {
    const working = (role) => directory.positionsWithRole(role, facilityId).filter(p => directory.fieldsOf(p).includes(field));
    const ops = working(ROLES.OPS);
    return ops.length ? one(ops) : one(working(ROLES.CD));
  }

  function timesOf(facilityId) {
    const kept = directory.kept(facilityId) ?? {};
    return { leadMin: kept.planPostLeadMin ?? LEAD_MIN, purgeMin: kept.planPurgeMin ?? PURGE_MIN };
  }

  /**
   * @param {string} field a plan's `depAerodrome`
   * @returns {{ facilityId: string, positionId: string|null, pickup: boolean, leadMin: number, purgeMin: number }|null}
   *   null when no Facility receives the field, or its own field has no single posting target
   */
  function routeField(field) {
    if (typeof field !== 'string' || !field || field === CATCH_ALL) return null;
    const facilityId = receiverOf(field);
    if (facilityId === null) return null;
    const own = directory.fieldsOfFacility(facilityId).includes(field) && directory.towered(field) === true;
    if (!own) return { facilityId, positionId: null, pickup: true, ...timesOf(facilityId) };
    const positionId = targetAt(facilityId, field);
    return positionId === null ? null : { facilityId, positionId, pickup: false, ...timesOf(facilityId) };
  }

  return { routeField, timesOf, facilityOf: (positionId) => directory.facilityOf(positionId) };
}

module.exports = { createPlanRouting, LEAD_MIN, PURGE_MIN };
