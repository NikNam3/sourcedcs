'use strict';

// Where the facility files are (docs/wip/DES-ROLES.md §4.5, docs/adr/0172). Every `efsp-facility-<name>.json` in
// config/ (shipped, in the image) and in the facility directory (CRCSYNC_EFSP_FACILITY_DIR, default state/, the
// volume) is one Facility: adding an airfield is dropping a file, never a code change, and a file only in the facility
// directory adds a Facility without an image rebuild. Per file name, the facility-directory copy replaces the shipped
// one whole (docs/adr/0048's read rule); writes always go to the facility directory. Which Facility a file is comes from
// its `facility` key, read by facility-load.js, never from the name.

const fs = require('fs');
const path = require('path');
const { dirs } = require('../state-paths');
const { checkPlanFieldsAcross } = require('./facility-schema-plans');

const FACILITY_FILE = /^efsp-facility-[a-z0-9-]+\.json$/;

// The per-file variables the facility directory replaced. One still set means a stale environment (docs/adr/0095:
// strict, no silent ignore).
const OLD_ENV_PREFIX = 'CRCSYNC_EFSP_FACILITY_CONFIG_PATH';

/** The directory facility files are read from first and written to. */
function facilityDir(env = process.env) {
  return env.CRCSYNC_EFSP_FACILITY_DIR || dirs(env).stateDir;
}

function namesIn(dir) {
  try {
    return fs.readdirSync(dir).filter(n => FACILITY_FILE.test(n));
  } catch (e) {
    if (e.code === 'ENOENT') return []; // a volume not yet written to has no directory
    throw e;
  }
}

/**
 * Every facility file, sorted by name.
 * @returns {Array<{name: string, readPath: string, writePath: string}>}
 */
function discoverFacilityFiles(env = process.env) {
  const { configDir } = dirs(env);
  const own = facilityDir(env);
  const names = [...new Set([...namesIn(configDir), ...namesIn(own)])].sort();
  return names.map(name => {
    const live = path.join(own, name);
    return { name, readPath: fs.existsSync(live) ? live : path.join(configDir, name), writePath: live };
  });
}

// A name that looks meant as a facility file but is not one (`efsp-facility-Konya.json`, `..._afb.JSON`): warned
// about at start-up, so a new airfield's file is not skipped without a word. A stray (`.bak`, a swap file) is not one.
const NEAR_MISS = /^efsp-facility-.*\.json$/i;

/** @returns {string[]} the paths, in config/ and the facility directory, of near-miss facility file names */
function nearMissFacilityFiles(env = process.env) {
  const out = [];
  for (const dir of [dirs(env).configDir, facilityDir(env)]) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    for (const n of names) if (NEAR_MISS.test(n) && !FACILITY_FILE.test(n)) out.push(path.join(dir, n));
  }
  return out;
}

/** Throws when a variable the facility directory replaced is still set. */
function checkNoOldFacilityEnv(env = process.env) {
  const stale = Object.keys(env).filter(k => k.startsWith(OLD_ENV_PREFIX) && env[k] !== undefined);
  if (stale.length) {
    throw new Error(`[efsp-facility-config] ${stale.join(', ')} is no longer read: facility files are discovered, so set CRCSYNC_EFSP_FACILITY_DIR to the directory holding efsp-facility-*.json copies instead (docs/adr/0172)`);
  }
}

/**
 * What no single file can judge: one Facility id, Position id and displayOrder per file (docs/adr/0132 §1), and one
 * file per plan field, with one "*" catch-all (DES-V26 §3.1).
 * @param {Array<{file: string, config: object}>} loaded  each discovered file's path and its valid config
 * @param {string[]} derivedIds  Facility ids no file may claim (RANGES)
 * @returns {string|null} null when fine, else the reason, naming both files
 */
function checkAcrossFiles(loaded, derivedIds) {
  const facilityAt = new Map();
  const positionAt = new Map();
  const orderAt = new Map();
  const bayAt = new Map();
  for (const { file, config } of loaded) {
    if (derivedIds.includes(config.facility)) return `${file}: Facility ${config.facility} is derived, never a file`;
    if (facilityAt.has(config.facility)) return `Facility ${config.facility} is in both ${facilityAt.get(config.facility)} and ${file}: a Facility id is one file's`;
    facilityAt.set(config.facility, file);
    if (orderAt.has(config.displayOrder)) return `displayOrder ${config.displayOrder} is in both ${orderAt.get(config.displayOrder)} and ${file}: each Facility needs its own`;
    orderAt.set(config.displayOrder, file);
    for (const positionId of config.positions) {
      if (positionAt.has(positionId)) return `Position ${positionId} is in both ${positionAt.get(positionId)} and ${file}: Position ids are unique across Facilities (docs/adr/0132 §1)`;
      positionAt.set(positionId, file);
    }
    // A Bay id names one Bay everywhere (DES-ROLES §4.3): the client keys its Bays by id across every Facility it holds.
    for (const bays of Object.values(config.bays || {})) {
      for (const { bayId } of bays) {
        if (bayAt.has(bayId) && bayAt.get(bayId) !== file) return `Bay ${bayId} is in both ${bayAt.get(bayId)} and ${file}: Bay ids are unique across Facilities (prefix a new file's Bays)`;
        bayAt.set(bayId, file);
      }
    }
  }
  return checkPlanFieldsAcross(loaded);
}

module.exports = { FACILITY_FILE, facilityDir, discoverFacilityFiles, nearMissFacilityFiles, checkNoOldFacilityEnv, checkAcrossFiles };
