'use strict';

// The RANGES Facility (guide §4.1's fifth Facility, §4.1 rule 2), the one derived Facility. It has no file: its
// Position set is DERIVED from the airspace definitions, every boot, so an on-disk override would freeze a `positions`
// array that then silently goes stale the moment an airspace is added or removed. Deriving it every boot is the whole
// point — there is nothing here a facility config could usefully say. Also spares a load-failure warning on every
// startup for a file that should never exist.
//
// A `RANGE` Position exists only for an airspace that has real control of its own (airspace-schema.js's
// usingPositionId). An ordinary MOA contributes no Position at all — a flight working inside one is approved onto a
// working frequency by whichever ATC Position owns the airspace, and there is nobody else to be. The definitions live
// in the registry (airspace-store.js, docs/adr/0098) and this module requires none of it: createEfsp derives the ids
// from every theater's saved definitions and the standing list, and hands them to facility-config.js's
// setRangePositionIds() before it builds the Facilities. Pure.

const { ROLES } = require('./authority/roles');

// The derived Facility of the range-control Positions: it has no file, so its id is written once, here.
const RANGES_FACILITY_ID = 'RANGES'; // not a Position id: the derived Facility's id

/** Facility ids no file may claim. */
const DERIVED_FACILITY_IDS = new Set([RANGES_FACILITY_ID]);

/** The role every Position of a derived Facility has, `{ facilityId: role }` (facility-directory.js's derivedRoles). */
const DERIVED_ROLES = Object.freeze(Object.fromEntries([...DERIVED_FACILITY_IDS].map(id => [id, ROLES.RANGE])));

/**
 * The RANGES config for these range-control Position ids.
 *
 * `bays` is empty and stays empty. §4.1: "RANGE works no Strips. It owns airspace state ... Give it a Runway Status
 * board", §4.2: "Airspace board (not a strip rack)". Its board is airspace-store.js, which is not a Bay of Strips, so
 * there is nothing for getAllBays() to return here — and because the client builds its Position tabs from Bays, a
 * range Position correctly never grows a strip-rack tab.
 *
 * Absent from `consolidation` and `handBack` deliberately: they exist for a vacated Position's Strips (defect D19),
 * and a Position that owns no Strips has none to strand.
 * @param {string[]} rangePositionIds
 */
function rangesConfig(rangePositionIds) {
  return {
    facility: RANGES_FACILITY_ID,
    positions: rangePositionIds,
    positionClasses: Object.fromEntries(rangePositionIds.map(id => [id, 'USING_AGENCY'])),
    consolidation: {},
    handBack: {},
    positionLetters: {},
    // `hiddenBlocks`, not the `blockVisibility` inclusion list docs/adr/0041 replaced — this config is derived and
    // never persisted, so the stale key was inert, but leaving it here invited the next reader to copy it.
    hiddenBlocks: {},
    // §4.1 rule 2: a range Position is the using agency and owns airspace state, not a scope. No selectors, and none
    // derived either — unlike `positions`, there is nothing in the airspace config that describes a radar.
    positionRadars: {},
    bays: {},
    dataOnly: false,
    aitAuthorized: false,
  };
}

module.exports = { RANGES_FACILITY_ID, DERIVED_FACILITY_IDS, DERIVED_ROLES, rangesConfig };
