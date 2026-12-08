'use strict';

// The kept modules' view of the facility files (STATE-MODEL-PLAN-S2 Task 14, P3): the old facility-config getters the
// radar picture, the station frequencies, the airspace registry and the conflict alert read, over the kept keys of the
// new files (`directory.kept(facilityId)`, src/facility/directory.js) in the shape they read today, plus the derived
// RANGES Facility (facility-ranges.js: its Positions are the airspaces' `usingPositionId`s, set once at start-up).
// The facility files themselves are read once, by src/facility/load.js; nothing here reads a file.
//
//   getFacilityIds() getFacilityConfig(f) getPositionSet(f) getPositionClass(p) getPositionLetter(p) allPositionLetters()
//   allAirportSurfacePositions() getPositionRadars(p, f) radarBearingPositionIds() getModeCIntruder(f) getConsolidation(f)
//                              facility-positions.js
//   setFrequencyOverlay(records) getPositionFrequencies(f) getSingleFrequencyApproach(f)   facility-frequencies.js
//   roleOf(p) facilityOf(p) positionsWithRole(f, role) hasRole(f, role)   the directory, and RANGES' one role
//   setRangePositionIds(ids)   the RANGES Positions (airspace registry, at start-up)

const { createPositionGetters } = require('./facility-positions');
const { createFrequencyGetters } = require('./facility-frequencies');
const { RANGES_FACILITY_ID, DERIVED_ROLES, rangesConfig } = require('./facility-ranges');

/** @param {{ directory: object }} deps the facility directory (src/facility/directory.js) */
function createKeptFacility({ directory }) {
  if (!directory) throw new Error('createKeptFacility: directory is required');
  let rangeIds = [];
  let configs = null;

  function rebuild() {
    configs = new Map(directory.facilityIds().map(id => [id, { handBack: {}, ...directory.kept(id) }]));
    configs.set(RANGES_FACILITY_ID, rangesConfig(rangeIds));
  }
  rebuild();

  const live = () => configs;
  const positions = createPositionGetters(live);
  const frequencies = createFrequencyGetters(live);
  const isRange = (positionId) => rangeIds.includes(positionId);

  function positionsWithRole(facilityId, role) {
    if (facilityId === RANGES_FACILITY_ID) return DERIVED_ROLES[RANGES_FACILITY_ID] === role ? [...rangeIds] : [];
    return directory.positionsWithRole(role, facilityId);
  }

  return {
    ...positions,
    ...frequencies,
    roleOf: (positionId) => directory.roleOf(positionId) ?? (isRange(positionId) ? DERIVED_ROLES[RANGES_FACILITY_ID] : null),
    facilityOf: (positionId) => directory.facilityOf(positionId) ?? (isRange(positionId) ? RANGES_FACILITY_ID : null),
    positionsWithRole,
    hasRole: (facilityId, role) => positionsWithRole(facilityId, role).length > 0,
    setRangePositionIds(ids) { rangeIds = [...new Set(ids)]; rebuild(); },
  };
}

module.exports = { createKeptFacility };
