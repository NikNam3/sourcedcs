'use strict';

// The efsp-snapshot's `facilityTopology` (DES-ROLES §4.7, ruling 2a), built from the facility directory of ADR 0177
// (STATE-MODEL-PLAN-S2 Task 14 fix: sign-on stays in stage 2, so the client keeps its directory). One entry per Facility
// in display order:
//   { facilityId, displayOrder, positions: [{ positionId, role, receives, sections, mayCreate, mayFile, startsAirborne }],
//     consolidation }
// `sections` are the names of the Position's strip sections in the file's order (an empty one is still drawn); `mayCreate`
// the file's `create` list (H281); `mayFile` its `file` list (DES-STEREO §5: the FILE button); `startsAirborne` where a strip made by hand starts: in the air at a Position that lists
// transits or owns a runway, else on the ground (STATE-MODEL-PLAN-S3 Task 4).
// Of the old entry's keys the new format no longer has: `receives` (a Position's Strip types a HANDOFF may deliver: there is
// no Strip and no Bay, ADR 0177; sent as [] so the client offers no Strip HANDOFF and warns nothing), `departureHandoff`,
// `arrivalFrom` and `tofiPartners` (replaced by `transfers`, `outbound` and `inbound`, which the flight wire answers),
// `receivers` and `approachButtons` (the carrier's, H204). They are left out; the client reads only the Positions and
// their roles.

const nameOf = (entry) => (typeof entry === 'string' ? entry : Object.keys(entry)[0]);

/** What the strip client needs to know of a Position (see the head). */
function stripsAt(positionId, directory) {
  const sections = directory.sectionsOf(positionId).map(nameOf);
  const ownsRunway = directory.fieldsOf(positionId).some(f => directory.runwayOwner(f) === positionId);
  return { sections, mayCreate: directory.mayCreate(positionId), mayFile: directory.mayFile(positionId), startsAirborne: sections.includes('transit') || ownsRunway };
}

/**
 * @param {object} facility the kept facility view (kept-facility.js): getFacilityIds, getFacilityConfig, roleOf
 * @param {object} directory the facility directory (facility/load.js): consolidationOf, sectionsOf, …
 * @returns {object[]}
 */
function wireTopology(facility, directory) {
  return facility.getFacilityIds().map((facilityId) => {
    const config = facility.getFacilityConfig(facilityId);
    const positions = [...(config.positions || [])];
    return {
      facilityId,
      displayOrder: config.displayOrder,
      positions: positions.map(positionId => ({ positionId, role: facility.roleOf(positionId), receives: [], ...stripsAt(positionId, directory) })),
      consolidation: Object.fromEntries(positions.map(p => [p, directory.consolidationOf(p)]).filter(([, list]) => list.length)),
    };
  });
}

module.exports = { wireTopology };
