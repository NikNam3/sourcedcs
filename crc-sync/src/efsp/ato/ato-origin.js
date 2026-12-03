'use strict';

// Where an ATO import lands (docs/adr/0071, docs/wip/DES-ROLES.md §4.3a). Guide §9.8: "TAC_C2 works mission lines", so
// the importing controller's acting Position must have the TAC_C2 role, and the lines go to ITS Facility's Board, into
// its one Bay that implies a MISSION's first state (TASKED), on that Bay's one Rack. Any number of tactical Facilities:
// each imports into its own; a controller holding TAC_C2 in two picks which one acts (the client; never the first).
// Tanker lines land there too; a tanker Bay stays inert (Q-L14-7). Pure over the facility config.

const { ROLES } = require('../authority/roles');

// A MISSION Strip's first state (authority/strip-types/mission.js): the Bay that implies it is where a tasked line waits.
const TASKED_STATE = 'TASKED';

/**
 * @param {object} facilityConfig the facility config (facilityOf, roleOf, getBaysFor)
 * @param {string} actingPositionId
 * @returns {{facilityId:string, positionId:string, bayId:string, rackId:string} | {refusal:{reason:string, detail:string}}}
 */
function importOriginFor(facilityConfig, actingPositionId) {
  const facilityId = facilityConfig && actingPositionId ? facilityConfig.facilityOf(actingPositionId) : null;
  if (!facilityId) return { refusal: { reason: 'VALIDATION_ERROR', detail: `unknown Position ${actingPositionId}` } };
  if (facilityConfig.roleOf(actingPositionId) !== ROLES.TAC_C2) {
    return { refusal: { reason: 'PERMISSION_DENIED', detail: `only a ${ROLES.TAC_C2} Position imports an ATO — it works the mission lines (guide §9.8)` } };
  }
  const bay = taskedBayOf(facilityConfig, actingPositionId, facilityId);
  return bay.refusal ? bay : { facilityId, positionId: actingPositionId, ...bay };
}

/** The acting Position's one TASKED Bay and its one Rack, or a refusal naming what the facility file holds. */
function taskedBayOf(facilityConfig, positionId, facilityId) {
  const tasked = (facilityConfig.getBaysFor(positionId, facilityId) || []).filter(b => b.impliesState === TASKED_STATE);
  if (tasked.length !== 1) {
    const which = tasked.length ? `${tasked.length} (${tasked.map(b => b.bayId).join(', ')})` : 'none';
    return { refusal: { reason: 'VALIDATION_ERROR', detail: `${positionId} needs exactly one Bay implying ${TASKED_STATE} to import an ATO into; its facility file has ${which}` } };
  }
  const [bay] = tasked;
  if (bay.rackIds.length !== 1) {
    return { refusal: { reason: 'VALIDATION_ERROR', detail: `${positionId}'s ${bay.bayId} has ${bay.rackIds.length} Racks (${bay.rackIds.join(', ')}); an ATO import needs one` } };
  }
  return { bayId: bay.bayId, rackId: bay.rackIds[0] };
}

module.exports = { importOriginFor, TASKED_STATE };
