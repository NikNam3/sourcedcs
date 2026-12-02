'use strict';

// Facility adaptation layer (EFSPImplementationGuide.md §8) — each Facility's data: Position set, Bay/Rack definitions,
// consolidation, the Bay-implies-State mapping. "The configurability is the specification" (§8.1).
//
// The data is not here. Each Facility is one discovered efsp-facility-<name>.json (facility-files.js, docs/adr/0172):
// every such file in config/ and in the facility directory (CRCSYNC_EFSP_FACILITY_DIR, default state/), its id the
// file's `facility` key, its order the file's `displayOrder`. facility-schema.js says what every key means and where
// its value comes from (the doctrine and [SOURCE-DEFINED] notes live there, per key, because a JSON file takes no
// comments). RANGES alone is derived from the airspace definitions, every boot (facility-ranges.js).
//
// This module holds the live state — the configs, where each came from, the directory and topology built from them —
// and composes the getters over it. The parts, one job each:
//   facility-load.js         reads and judges the files and the set; checks a replacement; writes one back
//   facility-ranges.js       the derived RANGES Facility
//   facility-positions.js    the Position, hat, class, letter, radar, Mode C Intruder and hidden-Block getters
//   facility-bays.js         the Bay getters
//   facility-frequencies.js  the frequency overlay (the SOT's answer) and the getters that join it
//   facility-lookup.js       deepClone and the throwing per-Facility lookup
// The configs are read when createFacilityConfig() is called, never at require time (docs/adr/0095 §4).
// setFacilityConfig re-validates, replaces the live copy and persists it to the facility directory, so a config
// survives a crc-sync restart; the module ships no editing UI. `configs` is a Map keyed by facilityId — see
// docs/adr/0013-facility-config-multi-facility.md.

const { validateConfig, validateRadarSelector, BAY_VIEWS } = require('./facility-schema');
const { createTopology } = require('./topology');
const { loadFacilities, checkReplacement, readShippedConfig, persistFacility, directoryOf } = require('./facility-load');
const { RANGES_FACILITY_ID, DERIVED_FACILITY_IDS, rangesConfig } = require('./facility-ranges');
const { deepClone } = require('./facility-lookup');
const { createPositionGetters } = require('./facility-positions');
const { createFrequencyGetters } = require('./facility-frequencies');
const { createBayGetters } = require('./facility-bays');

/**
 * The Facilities' configuration, read now from `env`'s paths (docs/adr/0095 §4). The composition root builds ONE and
 * passes it down; there is no module-level instance. A missing or invalid file throws here, so start-up stops with it.
 * @param {{env?: NodeJS.ProcessEnv}} [deps]
 */
function createFacilityConfig({ env = process.env } = {}) {
  let rangePositionIds = [];
  let configs = null; // Map<facilityId, config>, filled by load()
  let files = new Map(); // Map<facilityId, {name, readPath, writePath}> (facility-files.js); none for RANGES
  let directory = null; // facility-directory.js: roleOf, facilityOf, positionsWithRole (docs/adr/0132 §2)
  let topology = null; // topology.js, rebuilt with the directory

  const live = () => configs;
  const positions = createPositionGetters(live);
  const frequencies = createFrequencyGetters(live);
  const bays = createBayGetters(live, frequencies.getSingleFrequencyApproach);

  function _rebuildDirectory() {
    directory = directoryOf(configs);
    topology = createTopology(configs, directory, { derivedFacilityIds: DERIVED_FACILITY_IDS });
  }

  /**
   * Reads every discovered facility file, in displayOrder, then RANGES. A second call is a no-op unless `reload` is
   * set, because setFacilityConfig changes the live Map.
   */
  function load({ reload = false } = {}) {
    if (configs && !reload) return;
    const loaded = loadFacilities(env, new Map([[RANGES_FACILITY_ID, rangesConfig(rangePositionIds)]]));
    configs = loaded.configs;
    files = loaded.files;
    _rebuildDirectory();
  }

  /**
   * The RANGES Facility's Positions: every distinct `usingPositionId` of every theater's definitions (R3-24: a change
   * takes effect at the next start). Called by createEfsp before the Facilities are built.
   */
  function setRangePositionIds(ids) {
    rangePositionIds = [...new Set(ids)];
    if (configs) { configs.set(RANGES_FACILITY_ID, rangesConfig(rangePositionIds)); _rebuildDirectory(); }
  }

  /** One Facility's shipped config (config/, never the facility directory), a fresh copy. For tests and tools that need the pristine file. */
  function getShippedConfig(facilityId) {
    if (DERIVED_FACILITY_IDS.has(facilityId)) return rangesConfig(rangePositionIds);
    return readShippedConfig(env, facilityId);
  }

  /**
   * Replaces one Facility's whole config (an explicit reload step, guide §8.4 — "a live Board MUST NOT be mutated by a
   * configuration change without an explicit reload"). `next` is the whole file and is checked as one, and with the
   * other files as load() checks them, so a change that would stop the next start-up is refused now, not saved;
   * nothing is merged in from the shipped copy. No editing UI calls this yet; it exists so one is additive later, and
   * so tests can exercise the persist path.
   */
  function setFacilityConfig(next, facilityId) {
    if (!next || typeof next !== 'object') return false;
    if (DERIVED_FACILITY_IDS.has(facilityId)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `${facilityId}'s Positions are derived from the airspace config — edit that instead` };
    }
    if (!configs.has(facilityId)) return { ok: false, reason: 'VALIDATION_ERROR', detail: `unknown facilityId ${facilityId}` };
    const whole = deepClone(next);
    const check = checkReplacement(configs, files, facilityId, whole);
    if (!check.ok) return check; // {ok:false, reason:'VALIDATION_ERROR', detail} — rejected, not persisted
    configs.set(facilityId, whole);
    _rebuildDirectory();
    persistFacility(files.get(facilityId), whole, facilityId);
    return true;
  }

  load();
  return {
    roleOf: (positionId) => directory.roleOf(positionId),
    facilityOf: (positionId) => directory.facilityOf(positionId),
    positionsWithRole: (facilityId, role) => directory.positionsWithRole(facilityId, role),
    hasRole: (facilityId, role) => directory.hasRole(facilityId, role),
    receiverFor: (facilityId, fromPositionId, role) => directory.receiverFor(facilityId, fromPositionId, role),
    feedOrder: (facilityId, role) => directory.feedOrder(facilityId, role),
    get topology() { return topology; }, // handoffTargetsFor, tofiPartnersOf, hatCandidatesOf, wireTopology (docs/adr/0172 §4)
    setRangePositionIds,
    ...positions,
    ...frequencies,
    ...bays,
    validateRadarSelector, validateConfig, BAY_VIEWS,
    setFacilityConfig, getShippedConfig, load,
  };
}

module.exports = { createFacilityConfig, RANGES_FACILITY_ID, validateConfig, validateRadarSelector, BAY_VIEWS };
