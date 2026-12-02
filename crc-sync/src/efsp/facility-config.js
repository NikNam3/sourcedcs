'use strict';

// Facility adaptation layer (EFSPImplementationGuide.md §8) — the loader for each Facility's data: Position set,
// Bay/Rack definitions, consolidation, the Bay-implies-State mapping. "The configurability is the
// specification" (§8.1).
//
// The data is not here. Each Facility is one discovered efsp-facility-<name>.json (facility-files.js, docs/adr/0172):
// every such file in config/ and in the facility directory (CRCSYNC_EFSP_FACILITY_DIR, default state/), its id the
// file's `facility` key, its order the file's `displayOrder`. This module loads them, lazily (the first use, or an
// explicit load(), never at require time), and answers questions about them. facility-schema.js says what every key
// means and where its value comes from (the doctrine and [SOURCE-DEFINED] notes live there, per key, because a JSON
// file takes no comments). A facility-directory copy replaces the shipped file WHOLE, never key by key. An invalid
// file, two files claiming one Facility, Position or display order, or a file that still carries the replaced
// `blockVisibility` list (docs/adr/0041) is a start-up error, not a silent fall back. RANGES alone is derived from the
// airspace definitions, every boot. setFacilityConfig re-validates, replaces the live copy and persists it to the
// facility directory, so a config survives a crc-sync restart; the module ships no editing UI.
//
// WP4A (docs/adr/0013) added a second Facility, `CENTER` (Ankara Center, Position `CTR`). A per-Facility getter takes
// its `facilityId` as a required trailing argument and throws on a missing or unknown one: there is no default
// Facility (docs/adr/0172, DES-ROLES §4.4).
// `configs` is a Map keyed by facilityId — see docs/adr/0013-facility-config-multi-facility.md.
//
// `bayImpliesState` (guide §3.5 rule 4 / §2 "Bay membership expresses operational state") only covers Bays whose
// name cleanly maps to one strip state — Filed, Arrivals and every Coordination Bay imply none. A Position's
// `-coordination` Bay is where the cross-Facility coordination primitives (authority/op-kinds.js's
// COORDINATION_OP_KINDS) land a proposed Strip replica (docs/adr/0015).

const fs = require('fs');
const runwayStatus = require('./runway-status'); // pure, requires nothing back (docs/adr/0061)
const schema = require('./facility-schema');
const frequencyConfig = require('./frequency-config'); // who works which frequency; the values are the SOT's (docs/adr/0171)
const { MCI_DEFAULT } = schema;
const { validateConfig, validateRadarSelector, BAY_VIEWS } = schema;
// The RANGES Facility's Position set is derived from the airspace definitions (see _rangesConfig). The definitions
// live in the registry (airspace-store.js, docs/adr/0098) and this module requires none of it: createEfsp derives the
// ids from every theater's saved definitions and the standing list, and hands them over with setRangePositionIds()
// before it builds the Facilities.
const path = require('path');
const { dirs, ensureDirFor } = require('../state-paths');
const facilityFiles = require('./facility-files'); // which files, read and written where (docs/adr/0172)
const { createFacilityDirectory } = require('./facility-directory'); // roleOf, facilityOf, positionsWithRole (docs/adr/0132 §2)
const { ROLES } = require('./authority/roles');
const { TRANSFERS } = require('./authority/transfers'); // every (sender roles -> role) transfer a rule makes (docs/adr/0172 §3)
const { checkTransfers } = require('./facility-schema-receivers');
const { checkTopology } = require('./facility-schema-topology'); // docs/adr/0172 §4
const { createTopology } = require('./topology');
const log = require('../log').logger('efsp:facility-config');

// The derived Facility of the range-control Positions: it has no file, so its id is written once, here.
const RANGES_FACILITY_ID = 'RANGES'; // not a Position id: the derived Facility's id

/**
 * The Facilities' configuration, read now from `env`'s paths (docs/adr/0095 §4). The composition root builds ONE and
 * passes it down; there is no module-level instance. A missing or invalid file throws here, so start-up stops with it.
 * @param {{env?: NodeJS.ProcessEnv}} [deps]
 */
function createFacilityConfig({ env = process.env } = {}) {
  let rangePositionIds = [];

  // The discovered facility files, `Map<facilityId, {name, readPath, writePath}>` (facility-files.js, docs/adr/0172),
  // filled by load(). A Facility's id is its file's `facility` key.
  let files = new Map();

  // RANGES has no file: its Position set
  // is DERIVED from airspace-schema.js, so an on-disk override would freeze a
  // `positions` array that then silently goes stale the moment an airspace is
  // added or removed. Deriving it every boot is the whole point — there is
  // nothing here a facility config could usefully say. Also spares a
  // load-failure warning on every startup for a file that should never exist.
  const DERIVED_FACILITY_IDS = new Set([RANGES_FACILITY_ID]);



  // The RANGES Facility (guide §4.1's fifth Facility, §4.1 rule 2). Unlike
  // every Facility above it, this one's Position set is DERIVED rather than
  // listed: a `RANGE` Position exists only for an airspace that has real
  // control of its own (airspace-schema.js's usingPositionId). An ordinary MOA
  // contributes no Position at all — a flight working inside one is approved
  // onto a working frequency by whichever ATC Position owns the airspace, and
  // there is nobody else to be.
  //
  // `bays` is empty and stays empty. §4.1: "RANGE works no Strips. It owns airspace
  // state ... Give it a Runway Status board", §4.2: "Airspace board (not a strip rack)". Its board is
  // airspace-store.js, which is not a Bay of Strips, so there is nothing for
  // getAllBays() to return here — and because the client builds its Position
  // tabs from Bays, a range Position correctly never grows a strip-rack tab.
  //
  // Absent from `consolidation` and `handBack` deliberately: they exist for a vacated
  // Position's Strips (defect D19), and a Position that owns no Strips has none to strand.
  function _rangesConfig() {
    return {
      facility: RANGES_FACILITY_ID,
      positions: rangePositionIds,
      positionClasses: Object.fromEntries(
        rangePositionIds.map(id => [id, 'USING_AGENCY'])
      ),
      consolidation: {},
      handBack: {},
      positionLetters: {},
      // `hiddenBlocks`, not the `blockVisibility` inclusion list docs/adr/0041
      // replaced — this config is derived and never persisted, so the stale key
      // was inert, but leaving it here invited the next reader to copy it.
      hiddenBlocks: {},
      // §4.1 rule 2: a range Position is the using agency and owns airspace state,
      // not a scope. No selectors, and none derived either — unlike `positions`,
      // there is nothing in the airspace config that describes a radar.
      positionRadars: {},
      bays: {},
      dataOnly: false,
      standingReleases: [],
      aitAuthorized: false,
    };
  }

  /** One Facility's shipped config (config/, never the facility directory), a fresh copy. For tests and tools that need the pristine file. */
  function getShippedConfig(facilityId) {
    if (DERIVED_FACILITY_IDS.has(facilityId)) return _rangesConfig();
    const { configDir } = dirs(env);
    for (const name of fs.readdirSync(configDir).filter(n => facilityFiles.FACILITY_FILE.test(n))) {
      const config = JSON.parse(fs.readFileSync(path.join(configDir, name), 'utf8'));
      if (config.facility === facilityId) return config;
    }
    return undefined;
  }

  function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }


  // An invalid facility file is a startup error, never a silent fall back to something else (S-ARCH2 (12)): a copy in
  // the facility directory replaces the shipped file WHOLE (no key-by-key merge), and what it says must pass the schema.
  function _loadOne(file) {
    let config;
    try {
      config = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      throw new Error(`[efsp-facility-config] ${file}: cannot read this facility file: ${e.message}`);
    }
    const id = config && typeof config.facility === 'string' ? config.facility : '(no facility key)';
    // `blockVisibility` was the inclusion list `hiddenBlocks` replaced (docs/adr/0041). No handling is left (ARCH-D5):
    // a file that still has one is an old file, and stops start-up rather than being half read.
    if (config && config.blockVisibility !== undefined) {
      throw new Error(`[efsp-facility-config] ${id}: ${file} still has a "blockVisibility" list, which was replaced by "hiddenBlocks" (docs/adr/0041): restate any narrowing as hiddenBlocks, or delete the file to use the shipped one`);
    }
    const check = schema.validateFacilityConfig(config);
    if (!check.ok) throw new Error(`[efsp-facility-config] ${id}: ${file} is not a valid facility config: ${check.detail}`);
    const frequencyProblem = frequencyConfig.checkFacility(config);
    if (frequencyProblem) throw new Error(`[efsp-facility-config] ${id}: ${file} is not a valid facility config: ${frequencyProblem}`);
    for (const warning of runwayStatus.runwayInventoryWarnings(config)) {
      log.warn(warning, { facilityId: id });
    }
    return config;
  }

  // The facilities, read when createFacilityConfig() is called (never at require time), and who is where in them.
  let configs = null;
  let directory = null;
  let topology = null; // topology.js, rebuilt with the directory
  const _directoryOf = (map) => createFacilityDirectory(map, { derivedRoles: Object.fromEntries([...DERIVED_FACILITY_IDS].map(id => [id, ROLES.RANGE])) });
  function _rebuildDirectory() { directory = _directoryOf(configs); topology = createTopology(configs, directory, { derivedFacilityIds: DERIVED_FACILITY_IDS }); }

  /**
   * Reads every discovered facility file, in displayOrder, then RANGES. A second call is a no-op unless `reload` is
   * set, because setFacilityConfig changes the live Map.
   */
  function load({ reload = false } = {}) {
    if (configs && !reload) return;
    facilityFiles.checkNoOldFacilityEnv(env);
    frequencyConfig.checkNoStateFile(env);
    const found = facilityFiles.discoverFacilityFiles(env);
    for (const file of facilityFiles.nearMissFacilityFiles(env)) {
      log.warn('not loaded: a facility file name is efsp-facility-<lower-case letters, digits, dashes>.json', { file });
    }
    if (!found.length) {
      throw new Error(`[efsp-facility-config] no facility files (efsp-facility-*.json) in ${dirs(env).configDir} or ${facilityFiles.facilityDir(env)}`);
    }
    const read = found.map(entry => ({ entry, file: entry.readPath, config: _loadOne(entry.readPath) }));
    const clash = facilityFiles.checkAcrossFiles(read, [...DERIVED_FACILITY_IDS]);
    if (clash) throw new Error(`[efsp-facility-config] ${clash}`);
    read.sort((a, b) => a.config.displayOrder - b.config.displayOrder);
    const loaded = new Map();
    const located = new Map();
    for (const { entry, config } of read) { loaded.set(config.facility, config); located.set(config.facility, entry); }
    for (const id of DERIVED_FACILITY_IDS) loaded.set(id, _rangesConfig());
    const across = frequencyConfig.checkAcross(loaded);
    if (across) {
      const paths = across.facilityIds.map(id => located.get(id).readPath);
      throw new Error(`[efsp-facility-config] ${paths.join(' and ')}: ${across.detail}`);
    }
    // Every transfer to a role several Positions of a Facility hold has its receivers named (docs/adr/0172 §3).
    checkTransfers(loaded, _directoryOf(loaded), TRANSFERS, { fileOf: (id) => located.get(id).readPath });
    const topologyProblem = checkTopology(loaded, _directoryOf(loaded), { fileOf: (id) => located.get(id).readPath });
    if (topologyProblem) throw new Error(`[efsp-facility-config] ${topologyProblem}`);
    configs = loaded;
    files = located;
    _rebuildDirectory();
  }

  function _configs() { return configs; }

  /** One Facility's live config; throws on a missing or unknown id (no default Facility, DES-ROLES §4.4). */
  function _configOf(facilityId) {
    const config = facilityId == null ? undefined : _configs().get(facilityId);
    if (!config) throw new Error('facility-config: unknown Facility: ' + facilityId);
    return config;
  }

  /**
   * The RANGES Facility's Positions: every distinct `usingPositionId` of every theater's definitions (R3-24: a change
   * takes effect at the next start). Called by createEfsp before the Facilities are built.
   */
  function setRangePositionIds(ids) {
    rangePositionIds = [...new Set(ids)];
    if (configs) { configs.set(RANGES_FACILITY_ID, _rangesConfig()); _rebuildDirectory(); }
  }

  function _persist(facilityId) {
    if (DERIVED_FACILITY_IDS.has(facilityId)) return; // see DERIVED_FACILITY_IDS
    try {
      const target = files.get(facilityId).writePath;
      ensureDirFor(target);
      fs.writeFileSync(target, JSON.stringify(_configs().get(facilityId), null, 2));
    } catch (e) {
      log.warn('failed to persist facility config', { facilityId, error: e.message });
    }
  }

  /** Every Facility this server knows about — index.js's composition root iterates this to build one {boardStore, positionStore} pair per Facility, generically (no hard-coded facility count). */
  function getFacilityIds() { return [..._configs().keys()]; }

  function getFacilityConfig(facilityId) { return deepClone(_configOf(facilityId)); }

  function getPositionSet(facilityId) { return [...(_configOf(facilityId).positions)]; }

  // The last frequencies.all answer's records by key (docs/adr/0171), null with no answer. Set only by
  // service-frequencies.js; the files are never written for it, and nothing keeps it but memory.
  let frequencyRecords = null;

  /** Replaces the frequency overlay: the answer's records, `Map<key, {mhz, ...}>`, or null with no answer (service-frequencies.js). */
  function setFrequencyOverlay(records) {
    frequencyRecords = records ? new Map([...records].map(([key, r]) => [key, { ...r }])) : null;
  }

  /** A Facility's Position frequencies, `{ <Position>: [ { label: service, mhz } ] }`: its positionServices joined with the answer; `{}` with none (frequency-config.js). */
  function getPositionFrequencies(facilityId) {
    const config = _configs().get(facilityId);
    return config ? frequencyConfig.positionFrequencies(config, frequencyRecords) : {};
  }

  /** The Facility's Mode C Intruder setting (docs/adr/0118); the terminal default when its file names none. */
  function getModeCIntruder(facilityId) {
    const mci = _configOf(facilityId).modeCIntruder || MCI_DEFAULT;
    return { baseAltitudeFt: mci.baseAltitudeFt, reference: mci.reference, highTerrainAglFt: mci.highTerrainAglFt ?? null, inhibitedPositions: [...(mci.inhibitedPositions || [])] };
  }

  /** `{ <Position>: [Position, ...] }`: who is offered a Position's hat, in order (docs/adr/0110). */
  function getConsolidation(facilityId) { return deepClone(_configOf(facilityId).consolidation); }

  /** What a PositionStore is built with: `{ consolidation, handBack }`. */
  function getHatMaps(facilityId) { return { consolidation: getConsolidation(facilityId), handBack: getHandBack(facilityId) }; }

  /** `{ <Position>: Position }`: the TACTICAL one-hop reassignment (docs/adr/0110 decision 7). */
  function getHandBack(facilityId) { return { ...(_configOf(facilityId).handBack) }; }

  /**
   * WP4A second slice — a Position's doctrinal class (guide §4.1's own Class
   * column: MILITARY_ATC/CIVIL_ATC/BASOPS/MRU/MRU_POSITION/NON_ATC/...),
   * permission.js's structural basis for D12 (an MRU/non-ATC Position must
   * never be granted a cross-Facility ATC coordination primitive, regardless
   * of any other Position the same controller also holds). Searches every
   * known Facility's own positionClasses map, not just one — Position IDs
   * are globally unique across Facilities in this slice (permission.js's own
   * header comment), so a caller never needs to know which Facility a
   * Position belongs to just to ask its class. Returns null for a Position
   * with no class recorded anywhere (not an error — a config predating this
   * field, or a genuinely classless test fixture).
   */
  function getPositionClass(positionId) {
    for (const config of _configs().values()) {
      const classes = config.positionClasses || {};
      if (Object.prototype.hasOwnProperty.call(classes, positionId)) return classes[positionId];
    }
    return null;
  }

  /** The one character an ATC scope draws for a contact this Position owns (docs/adr/0088); null when none is configured. */
  function getPositionLetter(positionId) {
    for (const config of _configs().values()) {
      const letters = config.positionLetters || {};
      if (Object.prototype.hasOwnProperty.call(letters, positionId)) return letters[positionId];
    }
    return null;
  }

  /** Every Facility's position letters, `{ facilityId: { positionId: letter } }` — sent in the EFSP snapshot (docs/adr/0088). */
  function allPositionLetters() {
    const out = {};
    for (const [facilityId, config] of _configs()) out[facilityId] = { ...(config.positionLetters || {}) };
    return out;
  }

  /** Every Facility's airport-surface Positions, `{ facilityId: [positionId] }` (H162), [] where none — sent in the EFSP snapshot. */
  function allAirportSurfacePositions() {
    const out = {};
    for (const [facilityId, config] of _configs()) out[facilityId] = [...(config.airportSurfacePositions || [])];
    return out;
  }

  /**
   * A Position's radar selectors (docs/adr/0043). Empty for a Position with no
   * scope — Ground and Clearance Delivery genuinely have none, and that is the
   * answer, not a gap.
   */
  function getPositionRadars(positionId, facilityId) {
    const config = _configOf(facilityId);
    return deepClone((config.positionRadars || {})[positionId] || []);
  }

  /** Every Position, anywhere, that has at least one radar selector — what the coverage panel calls a "radar Position". */
  function radarBearingPositionIds() {
    const out = [];
    for (const config of _configs().values()) {
      for (const [positionId, selectors] of Object.entries(config.positionRadars || {})) {
        if (Array.isArray(selectors) && selectors.length) out.push(positionId);
      }
    }
    return out;
  }

  function getBaysFor(positionId, facilityId) {
    return deepClone(_configOf(facilityId).bays[positionId] || []);
  }

  /**
   * May this Facility write this Block on this strip type? (guide §8.1 — "the
   * configurability is the specification.")
   *
   * Expressed as what a Facility HIDES, not what it shows. The original shape
   * was an inclusion list, which looked equivalent and was not: a persisted
   * list is a snapshot of "everything that existed the day it was written", so
   * every Block invented afterwards silently fell outside it. The shipped
   * configs had frozen lists from before the separation-model Blocks existed,
   * which meant `IFR`/`RSVC`/`SREG` were unwritable on the real server — and
   * since completing a TOFI exit requires setting `SREG` to ATC, tactical
   * control could be entered and never left. The release Blocks 14A/14D and
   * the frequency Block 22 were caught the same way. Tests never saw it
   * because they build config from the defaults, which are derived from the
   * Block Map and so are always current.
   *
   * An exclusion list cannot drift that way: a new Block is visible until
   * somebody deliberately hides it.
   */
  function isBlockVisible(stripType, blockId, facilityId) {
    const config = _configOf(facilityId);
    const hidden = (config.hiddenBlocks || {})[stripType];
    return !hidden || !hidden.includes(blockId);
  }

  // Includes each Bay's owning positionId — lost by a plain Object.values()
  // flatten otherwise, and the client needs it to keep Bays "grouped by
  // Position, never merged into one undifferentiated pile" (guide §4.8.5
  // rule 2). Also stamps facilityId, since a client can be signed on at Positions
  // across both Facilities and needs to know which Board a Bay belongs to.
  function getAllBays(facilityId) {
    const out = [];
    const config = _configOf(facilityId);
    for (const [positionId, bays] of Object.entries(config.bays)) {
      for (const bay of bays) {
        const d = { ...deepClone(bay), positionId, facilityId };
        // The SFA Bay carries its pool, so a client draws the frequencies from the Bay it shows (docs/adr/0117).
        // Its Racks are the pool's, so a record beyond the file's numbers is one of its Racks (docs/adr/0171).
        // `poolRackIds` are the file's Racks (the pool's uses), which stay with no record; a client keeps the Bay in step
        // from the frequency rows with it.
        if (bay.view === 'sfa-freqs' && config.singleFrequencyApproach) { d.sfaPool = getSingleFrequencyApproach(facilityId).pool; d.poolRackIds = [...d.rackIds]; d.rackIds = [...d.rackIds, ...d.sfaPool.map(p => p.rackId).filter(r => !d.rackIds.includes(r))]; }
        out.push(d);
      }
    }
    return out;
  }

  /**
   * Is this a Bay this Facility actually has?
   *
   * Nothing checked until a scenario created a Strip in `ctr-overflights` when
   * the Bay is `ctr-overflight`: the Strip was created, took a beacon code, and
   * appeared in no Rack on any Board — invisible and unrecoverable, because
   * every read path goes through a Bay. A typo in a client, or a stale bayId
   * after a config change, produced a ghost.
   */
  function bayExists(bayId, facilityId) {
    return getAllBays(facilityId).some(b => b.bayId === bayId);
  }

  /** One Bay's descriptor (bayId, rackIds, impliesState, and the `view` / `capacity` flags), with its positionId, or null. */
  function getBay(bayId, facilityId) {
    return getAllBays(facilityId).find(b => b.bayId === bayId) || null;
  }

  /**
   * A Facility's single frequency approach (docs/adr/0117), its pool as Racks `[{ rackId: 'freq-<n>', mhz, use, key }]`
   * from the answer (frequency-config.js's sfaPool: `mhz: null` for a number with no record), or null when it has none.
   */
  function getSingleFrequencyApproach(facilityId) {
    const config = _configs().get(facilityId);
    if (!config || !config.singleFrequencyApproach) return null;
    const sfa = deepClone(config.singleFrequencyApproach);
    return { ...sfa, pool: frequencyConfig.sfaPool(sfa.pool, frequencyRecords) };
  }

  /** A Bay's configured implied EfspState (guide §3.5 rule 4), or null if the Bay doesn't imply one. */
  function bayImpliesState(bayId, facilityId) {
    const bay = getAllBays(facilityId).find(b => b.bayId === bayId);
    return (bay && bay.impliesState) || null;
  }

  /**
   * Replaces one Facility's whole config (an explicit reload step, guide
   * §8.4 — "a live Board MUST NOT be mutated by a configuration change
   * without an explicit reload"). `next` is the whole file and is checked as one
   * (facility-schema.js's validateFacilityConfig); nothing is merged in from the
   * shipped copy. No editing UI calls this yet; it exists so
   * one is additive later, and so tests can exercise the persist path.
   */
  function setFacilityConfig(next, facilityId) {
    if (!next || typeof next !== 'object') return false;
    if (DERIVED_FACILITY_IDS.has(facilityId)) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: `${facilityId}'s Positions are derived from the airspace config — edit that instead` };
    }
    if (!_configs().has(facilityId)) return { ok: false, reason: 'VALIDATION_ERROR', detail: `unknown facilityId ${facilityId}` };
    const whole = deepClone(next);
    const check = schema.validateFacilityConfig(whole, facilityId);
    if (!check.ok) return check; // {ok:false, reason:'VALIDATION_ERROR', detail} — rejected, not persisted
    const frequencyProblem = frequencyConfig.checkFacility(whole);
    if (frequencyProblem) return { ok: false, reason: 'VALIDATION_ERROR', detail: frequencyProblem };
    // The checks load() makes across the files, on the candidate set: a change that would stop the next start-up is
    // refused now, not saved (one Position id, Facility id and displayOrder per file; every transfer's receivers named).
    const candidate = new Map(_configs()); candidate.set(facilityId, whole);
    const asFiles = [...files].map(([id, entry]) => ({ file: entry.readPath, config: candidate.get(id) }));
    const clash = facilityFiles.checkAcrossFiles(asFiles, [...DERIVED_FACILITY_IDS]);
    if (clash) return { ok: false, reason: 'VALIDATION_ERROR', detail: clash };
    const across = frequencyConfig.checkAcross(candidate);
    if (across) return { ok: false, reason: 'VALIDATION_ERROR', detail: across.detail };
    try {
      checkTransfers(candidate, _directoryOf(candidate), TRANSFERS, { fileOf: (id) => (files.get(id) ? files.get(id).readPath : id) });
    } catch (e) {
      return { ok: false, reason: 'VALIDATION_ERROR', detail: e.message };
    }
    const topologyProblem = checkTopology(candidate, _directoryOf(candidate), { fileOf: (id) => (files.get(id) ? files.get(id).readPath : id) });
    if (topologyProblem) return { ok: false, reason: 'VALIDATION_ERROR', detail: topologyProblem };
    _configs().set(facilityId, whole);
    _rebuildDirectory();
    _persist(facilityId);
    return true;
  }

  /** The Bay whose configured impliesState matches `state` for a Position, or that Position's first Bay as a defensive fallback (guide §3.5 rule 4 accelerator target). */
  function bayForImpliedState(positionId, state, facilityId) {
    const bays = getBaysFor(positionId, facilityId);
    // The fallback never lands on a strip-type Bay (`holdsStripType`, docs/adr/0087): that Bay belongs to one strip type, and a caller
    // that gets it back for another strip type's Strip files the Strip under the wrong strip type.
    return bays.find(b => b.impliesState === state) || bays.find(b => !b.holdsStripType) || null;
  }

  /** The strip type a Bay is reserved for (`holdsStripType`, docs/adr/0087), or null for an ordinary Bay. */
  function bayHoldsStripType(bayId, facilityId) {
    const bay = getAllBays(facilityId).find(b => b.bayId === bayId);
    return (bay && bay.holdsStripType) || null;
  }

  /**
   * The Bay a proposed cross-Facility coordination replica lands in for a
   * Position (WP4A, docs/adr/0015) — the Bay whose id ends '-coordination',
   * used by HANDOFF/POINT_OUT/TRAFFIC/OPERATIONAL_REQUEST/AIT's PROPOSE action.
   * Returns null if the Position has no Coordination Bay configured
   * (board/coordination.js treats that as "this Position cannot receive a
   * coordination proposal at all").
   */
  function coordinationBayFor(positionId, facilityId) {
    const bays = getBaysFor(positionId, facilityId);
    return bays.find(b => b.bayId.endsWith('-coordination')) || null;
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
    getFacilityIds,
    getFacilityConfig, getPositionSet, getPositionClass, getPositionLetter, allPositionLetters, allAirportSurfacePositions, getConsolidation, getHandBack, getHatMaps, getPositionFrequencies, getModeCIntruder, getBaysFor, getAllBays, isBlockVisible,
    getPositionRadars, radarBearingPositionIds, validateRadarSelector,
    bayImpliesState, bayHoldsStripType, bayForImpliedState, bayExists, coordinationBayFor, setFacilityConfig, validateConfig,
    getBay, getSingleFrequencyApproach, BAY_VIEWS,
    setFrequencyOverlay,
    getShippedConfig, load,
  };
}

module.exports = { createFacilityConfig, RANGES_FACILITY_ID, validateConfig, validateRadarSelector, BAY_VIEWS };
