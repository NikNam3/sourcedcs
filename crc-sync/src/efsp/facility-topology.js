'use strict';

// The efsp-snapshot's `facilityTopology` (DES-ROLES §4.7, ruling 2a), built from the facility directory of ADR 0177
// (STATE-MODEL-PLAN-S2 Task 14 fix: sign-on stays in stage 2, so the client keeps its directory). One entry per Facility
// in display order, the derived ones (RANGES, from the airspaces) last with displayOrder null and `derived: true`:
//   { facilityId, displayOrder, derived, positions: [{ positionId, role, receives }], consolidation }
// Of the old entry's keys the new format no longer has: `receives` (a Position's Strip types a HANDOFF may deliver: there is
// no Strip and no Bay, ADR 0177; sent as [] so the client offers no Strip HANDOFF and warns nothing), `departureHandoff`,
// `arrivalFrom` and `tofiPartners` (replaced by `transfers`, `outbound` and `inbound`, which the flight wire answers),
// `receivers` and `approachButtons` (the carrier's, H204). They are left out; the client reads only the Positions and
// their roles.

const { DERIVED_FACILITY_IDS } = require('./facility-ranges');

/**
 * @param {object} facility the kept facility view (kept-facility.js): getFacilityIds, getFacilityConfig, roleOf
 * @param {object} directory the facility directory (facility/load.js): consolidationOf
 * @returns {object[]}
 */
function wireTopology(facility, directory) {
  return facility.getFacilityIds().map((facilityId) => {
    const derived = DERIVED_FACILITY_IDS.has(facilityId);
    const config = facility.getFacilityConfig(facilityId);
    const positions = [...(config.positions || [])];
    return {
      facilityId,
      displayOrder: derived ? null : config.displayOrder,
      derived,
      positions: positions.map(positionId => ({ positionId, role: facility.roleOf(positionId), receives: [] })),
      consolidation: Object.fromEntries(positions.map(p => [p, directory.consolidationOf(p)]).filter(([, list]) => list.length)),
    };
  });
}

module.exports = { wireTopology };
