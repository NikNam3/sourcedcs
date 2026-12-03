'use strict';

// Which Facility and Position a filed plan posts to (DES-V26 §3.1). The departure field (`depAerodrome`, a ship's name,
// or ZZZZ) goes to the facility file whose `planFields` names it, else to the one naming "*" (facility-schema-plans.js;
// start-up guarantees one of each at most). In that Facility:
//   - the field is its own tower field (`runwayStatus.airportIcao`, with an LC): its first OPS (PROPOSED), else its
//     first CD (PENDING_CLEARANCE); not a pickup;
//   - any other field: a pickup (§4) at its first AP, else its first CTR.
// No receiving Facility, or none of those roles there: null. Read per call, so a replaced facility config applies at
// once. Rules name roles (ROLES.X), never a Position or Facility id (docs/adr/0132).

const { ROLES } = require('../authority/roles');
const { CATCH_ALL, planFieldsOf, planTimesOf } = require('../facility-schema-plans');

const OWN_FIELD = Object.freeze([ROLES.OPS, ROLES.CD]);
const PICKUP = Object.freeze([ROLES.AP, ROLES.CTR]);

/**
 * @param {{ getFacilityIds: () => string[], getFacilityConfig: (id: string) => object|undefined,
 *           positionsWithRole: (facilityId: string, role: string) => string[],
 *           hasRole: (facilityId: string, role: string) => boolean }} deps
 */
function createPlanRouting({ getFacilityIds, getFacilityConfig, positionsWithRole, hasRole }) {
  function receiverOf(field) {
    let catchAll = null;
    for (const facilityId of getFacilityIds()) {
      const config = getFacilityConfig(facilityId);
      if (!config) continue;
      const fields = planFieldsOf(config, hasRole(facilityId, ROLES.LC));
      if (fields.includes(field)) return { facilityId, config };
      if (!catchAll && fields.includes(CATCH_ALL)) catchAll = { facilityId, config };
    }
    return catchAll;
  }

  /** @returns {{facilityId: string, role: string, pickup: boolean, positionId: string, leadMin: number, purgeMin: number}|null} */
  function routeField(field) {
    if (typeof field !== 'string' || !field || field === CATCH_ALL) return null;
    const receiver = receiverOf(field);
    if (!receiver) return null;
    const { facilityId, config } = receiver;
    const icao = config.runwayStatus && config.runwayStatus.airportIcao;
    const ownField = hasRole(facilityId, ROLES.LC) && icao === field;
    for (const role of ownField ? OWN_FIELD : PICKUP) {
      const [positionId] = positionsWithRole(facilityId, role);
      if (positionId) return { facilityId, role, pickup: !ownField, positionId, ...planTimesOf(config) };
    }
    return null;
  }

  return { routeField };
}

module.exports = { createPlanRouting };
