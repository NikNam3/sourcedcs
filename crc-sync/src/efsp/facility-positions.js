'use strict';

// The facility-config getters about Positions: the Position set, who takes a hat, a Position's class, letter and radar
// selectors and the Mode C Intruder setting (kept-facility.js assembles them). Each
// reads the live configs through `configs()`, since load() and setFacilityConfig replace them. A per-Facility getter
// takes its `facilityId` as a required trailing argument and throws on a missing or unknown one: there is no default
// Facility (docs/adr/0172, DES-ROLES §4.4).

const { MCI_DEFAULT } = require('../facility/schema-kept');
const { deepClone, configOf } = require('./facility-lookup');

/** @param {() => Map<string, object>} configs  the live configs, keyed by facilityId */
function createPositionGetters(configs) {
  const of = (facilityId) => configOf(configs(), facilityId);

  /** Every Facility this server knows about — index.js's composition root iterates this to build one {boardStore, positionStore} pair per Facility, generically (no hard-coded facility count). */
  function getFacilityIds() { return [...configs().keys()]; }

  function getFacilityConfig(facilityId) { return deepClone(of(facilityId)); }

  function getPositionSet(facilityId) { return [...(of(facilityId).positions)]; }

  /** The Facility's Mode C Intruder setting (docs/adr/0118); the terminal default when its file names none. */
  function getModeCIntruder(facilityId) {
    const mci = of(facilityId).modeCIntruder || MCI_DEFAULT;
    return { baseAltitudeFt: mci.baseAltitudeFt, reference: mci.reference, highTerrainAglFt: mci.highTerrainAglFt ?? null, inhibitedPositions: [...(mci.inhibitedPositions || [])] };
  }

  /** `{ <Position>: [Position, ...] }`: who is offered a Position's hat, in order (docs/adr/0110). */
  function getConsolidation(facilityId) { return deepClone(of(facilityId).consolidation); }

  // A Position id is globally unique across Facilities (docs/adr/0132 §1), so the by-Position lookups search every
  // Facility and a caller never needs to know which Facility a Position belongs to.
  function _findIn(key, positionId) {
    for (const config of configs().values()) {
      const map = config[key] || {};
      if (Object.prototype.hasOwnProperty.call(map, positionId)) return map[positionId];
    }
    return null;
  }

  /**
   * A Position's doctrinal class (guide §4.1's own Class column: MILITARY_ATC/CIVIL_ATC/BASOPS/MRU/MRU_POSITION/
   * NON_ATC/...), permission.js's structural basis for D12 (an MRU/non-ATC Position must never be granted a
   * cross-Facility ATC coordination primitive, regardless of any other Position the same controller also holds).
   * Returns null for a Position with no class recorded anywhere (not an error — a genuinely classless test fixture).
   */
  function getPositionClass(positionId) { return _findIn('positionClasses', positionId); }

  /** The one character an ATC scope draws for a contact this Position owns (docs/adr/0088); null when none is configured. */
  function getPositionLetter(positionId) { return _findIn('positionLetters', positionId); }

  /** Every Facility's position letters, `{ facilityId: { positionId: letter } }` — sent in the EFSP snapshot (docs/adr/0088). */
  function allPositionLetters() {
    const out = {};
    for (const [facilityId, config] of configs()) out[facilityId] = { ...(config.positionLetters || {}) };
    return out;
  }

  /** Every Facility's airport-surface Positions, `{ facilityId: [positionId] }` (H162), [] where none — sent in the EFSP snapshot. */
  function allAirportSurfacePositions() {
    const out = {};
    for (const [facilityId, config] of configs()) out[facilityId] = [...(config.airportSurfacePositions || [])];
    return out;
  }

  /**
   * A Position's radar selectors (docs/adr/0043). Empty for a Position with no scope — Ground and Clearance Delivery
   * genuinely have none, and that is the answer, not a gap.
   */
  function getPositionRadars(positionId, facilityId) {
    return deepClone((of(facilityId).positionRadars || {})[positionId] || []);
  }

  /** Every Position, anywhere, that has at least one radar selector — what the coverage panel calls a "radar Position". */
  function radarBearingPositionIds() {
    const out = [];
    for (const config of configs().values()) {
      for (const [positionId, selectors] of Object.entries(config.positionRadars || {})) {
        if (Array.isArray(selectors) && selectors.length) out.push(positionId);
      }
    }
    return out;
  }

  return {
    getFacilityIds, getFacilityConfig, getPositionSet, getModeCIntruder, getConsolidation,
    getPositionClass, getPositionLetter, allPositionLetters, allAirportSurfacePositions, getPositionRadars,
    radarBearingPositionIds,
  };
}

module.exports = { createPositionGetters };
