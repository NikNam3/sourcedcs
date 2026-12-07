'use strict';

// Reading the facility files at start-up (STATE-MODEL-PLAN-S2 Task 3; ADR 0095's strict start-up): files.js finds them,
// schema.js judges each one, checks.js the set, directory.js answers questions over them. An unreadable file, an invalid
// one (an old-format copy in the state dir included) or a clash between files stops start-up with a FacilityFileError
// naming the file(s) and the reason; nothing is merged, defaulted or half read. Nothing runs at require time.

const fs = require('fs');
const files = require('./files.js');
const { dirs } = require('../state-paths');
const { validateFacility } = require('./schema.js');
const { checkAcross } = require('./checks.js');
const { createDirectory } = require('./directory.js');
const log = require('../log').logger('facility');

/** A facility file stops start-up: `file` is its path (two joined by " and " for a clash), `reason` the problem. */
class FacilityFileError extends Error {
  constructor(file, reason) {
    super(`[facility] ${file}: ${reason}`);
    this.name = 'FacilityFileError';
    this.file = file;
    this.reason = reason;
  }
}

function deepFreeze(v) {
  if (v && typeof v === 'object') { for (const x of Object.values(v)) deepFreeze(x); Object.freeze(v); }
  return v;
}

/** Reads and judges one file; throws FacilityFileError. */
function readFacilityFile(file) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new FacilityFileError(file, `cannot read this facility file: ${e.message}`);
  }
  const problem = validateFacility(config);
  if (problem) throw new FacilityFileError(file, problem);
  return deepFreeze(config);
}

/**
 * @typedef {{ id: string, name: string, readPath: string, writePath: string, config: object }} Facility
 * @param {{ env: NodeJS.ProcessEnv }} opts
 * @returns {{ files: Facility[], directory: ReturnType<typeof createDirectory> }}  files in displayOrder
 */
function loadFacilities({ env }) {
  files.checkNoReplacedInputs(env);
  for (const file of files.nearMissFacilityFiles(env)) {
    log.warn('not loaded: a facility file name is efsp-facility-<lower-case letters, digits, dashes>.json', { file });
  }
  const found = files.discoverFacilityFiles(env);
  if (!found.length) {
    throw new FacilityFileError(`${dirs(env).configDir} and ${files.facilityDir(env)}`, 'no facility files (efsp-facility-*.json)');
  }
  const read = found.map(entry => ({ ...entry, config: readFacilityFile(entry.readPath) }));
  const clash = checkAcross(read.map(f => ({ file: f.readPath, config: f.config })));
  if (clash) throw new FacilityFileError(clash.files.join(' and '), clash.reason);
  const loaded = read.map(f => ({ id: f.config.facility, ...f })).sort((a, b) => a.config.displayOrder - b.config.displayOrder);
  return { files: loaded, directory: createDirectory(loaded) };
}

module.exports = { FacilityFileError, readFacilityFile, loadFacilities };
