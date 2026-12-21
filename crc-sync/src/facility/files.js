'use strict';

// Where the facility files are (docs/adr/0172, kept by STATE-MODEL-PLAN-S2 Task 3; copied from src/efsp/facility-files.js,
// which stays until Task 15). Every `efsp-facility-<name>.json` in config/ (shipped, in the image) and in the facility
// directory (CRCSYNC_EFSP_FACILITY_DIR, default state/, the volume) is one Facility: adding an airfield is dropping a
// file. Per file name, the facility-directory copy replaces the shipped one WHOLE (docs/adr/0048's read rule, never key
// by key); writes go to the facility directory. Which Facility a file is comes from its `facility` key, never the name.
// I/O lives here and in load.js only (the plan's Global Constraints). Nothing runs at require time (docs/adr/0095 §4).

const fs = require('fs');
const path = require('path');
const { dirs } = require('../state-paths');

const FACILITY_FILE = /^efsp-facility-[a-z0-9-]+\.json$/;
// A name meant as a facility file that is not one (`efsp-facility-Konya.json`): warned about, so it is not skipped silently.
const NEAR_MISS = /^efsp-facility-.*\.json$/i;
// The per-file variables the facility directory replaced: one still set is a stale environment (docs/adr/0095: strict).
const OLD_ENV_PREFIX = 'CRCSYNC_EFSP_FACILITY_CONFIG_PATH';
// Tables that moved into the SOT: a state file or a path variable left behind is refused, naming where the data is now.
const MOVED_TO_SOT = [
  { file: 'efsp-frequencies.json', env: null, now: 'frequencies live in the SOT (docs/adr/0171); delete it after the import' },
  { file: 'efsp-stereo-routes.json', env: 'CRCSYNC_EFSP_STEREO_ROUTES_PATH',
    now: 'stereo routes live in the SOT (routes.stereo, docs/wip/DES-STEREO.md); delete it after the put' },
];

/** The directory facility files are read from first and written to. */
function facilityDir(env) {
  return env.CRCSYNC_EFSP_FACILITY_DIR || dirs(env).stateDir;
}

function namesIn(dir) {
  try {
    return fs.readdirSync(dir);
  } catch (e) {
    if (e.code === 'ENOENT') return []; // a volume not yet written to has no directory
    throw e;
  }
}

/**
 * Every facility file, sorted by name.
 * @param {NodeJS.ProcessEnv} env
 * @returns {Array<{name: string, readPath: string, writePath: string}>}
 */
function discoverFacilityFiles(env) {
  const { configDir } = dirs(env);
  const own = facilityDir(env);
  const names = [...new Set([...namesIn(configDir), ...namesIn(own)].filter(n => FACILITY_FILE.test(n)))].sort();
  return names.map(name => {
    const live = path.join(own, name);
    return { name, readPath: fs.existsSync(live) ? live : path.join(configDir, name), writePath: live };
  });
}

/** @returns {string[]} the paths of near-miss facility file names in config/ and the facility directory */
function nearMissFacilityFiles(env) {
  const out = [];
  for (const dir of [dirs(env).configDir, facilityDir(env)]) {
    for (const n of namesIn(dir)) if (NEAR_MISS.test(n) && !FACILITY_FILE.test(n)) out.push(path.join(dir, n));
  }
  return out;
}

/** Throws when the environment or the state dir still holds what the facility files replaced. */
function checkNoReplacedInputs(env) {
  const stale = Object.keys(env).filter(k => k.startsWith(OLD_ENV_PREFIX) && env[k] !== undefined);
  if (stale.length) {
    throw new Error(`[facility] ${stale.join(', ')} is no longer read: facility files are discovered, so set CRCSYNC_EFSP_FACILITY_DIR to the directory holding efsp-facility-*.json copies instead (docs/adr/0172)`);
  }
  for (const moved of MOVED_TO_SOT) {
    if (moved.env && env[moved.env] !== undefined) throw new Error(`[facility] ${moved.env} is no longer read: ${moved.now}`);
    const file = path.join(dirs(env).stateDir, moved.file);
    if (fs.existsSync(file)) throw new Error(`[facility] ${file}: ${moved.file} is no longer read: ${moved.now}`);
  }
}

module.exports = { FACILITY_FILE, facilityDir, discoverFacilityFiles, nearMissFacilityFiles, checkNoReplacedInputs };
