'use strict';

// The kept modules' view of the facility files (STATE-MODEL-PLAN-S2 Task 14, P3): the getters the radar picture, the station
// frequencies and the conflict alert read, over the kept keys of the files (`directory.kept(facilityId)`,
// src/facility/directory.js). The files themselves are read once, by src/facility/load.js; nothing here reads a file.
//
//   getFacilityIds() getFacilityConfig(f) getPositionSet(f) getPositionClass(p) getPositionLetter(p) allPositionLetters()
//   allAirportSurfacePositions() getPositionRadars(p, f) radarBearingPositionIds() getModeCIntruder(f) getConsolidation(f)
//                              facility-positions.js
//   setFrequencyOverlay(records) getPositionFrequencies(f) getSingleFrequencyApproach(f)   facility-frequencies.js
//   roleOf(p) facilityOf(p) positionsWithRole(f, role) hasRole(f, role)   the directory

const { createPositionGetters } = require('./facility-positions');
const { createFrequencyGetters } = require('./facility-frequencies');

/** @param {{ directory: object }} deps the facility directory (src/facility/directory.js) */
function createKeptFacility({ directory }) {
  if (!directory) throw new Error('createKeptFacility: directory is required');
  const configs = new Map(directory.facilityIds().map(id => [id, directory.kept(id)]));
  const live = () => configs;
  const positionsWithRole = (facilityId, role) => directory.positionsWithRole(role, facilityId);
  return {
    ...createPositionGetters(live),
    ...createFrequencyGetters(live),
    roleOf: (positionId) => directory.roleOf(positionId) ?? null,
    facilityOf: (positionId) => directory.facilityOf(positionId) ?? null,
    positionsWithRole,
    hasRole: (facilityId, role) => positionsWithRole(facilityId, role).length > 0,
  };
}

module.exports = { createKeptFacility };
