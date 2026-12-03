'use strict';

// Reading and writing the facility files (docs/adr/0172): which files is facility-files.js, what a file must say is
// facility-schema.js; this module reads them, judges each one and the set, and writes one back. An invalid file, two
// files claiming one Facility, Position or display order, or a file that still carries the replaced `blockVisibility`
// list (docs/adr/0041) is a start-up error, not a silent fall back (S-ARCH2 (12)): a copy in the facility directory
// replaces the shipped file WHOLE, never key by key. Nothing here runs at require time (docs/adr/0095 §4).

const fs = require('fs');
const path = require('path');
const { dirs, ensureDirFor } = require('../state-paths');
const runwayStatus = require('./runway-status'); // pure, requires nothing back (docs/adr/0061)
const schema = require('./facility-schema');
const frequencyConfig = require('./frequency-config'); // who works which frequency; the values are the SOT's (docs/adr/0171)
const facilityFiles = require('./facility-files');
const { createFacilityDirectory } = require('./facility-directory');
const { TRANSFERS } = require('./authority/transfers'); // every (sender roles -> role) transfer a rule makes (docs/adr/0172 §3)
const { checkTransfers } = require('./facility-schema-receivers');
const { checkTopology } = require('./facility-schema-topology'); // docs/adr/0172 §4
const { checkTopologyGrants } = require('./topology-grants'); // DES-ROLES §4.2a: never offer a target the rules refuse
const { DERIVED_FACILITY_IDS, DERIVED_ROLES } = require('./facility-ranges');
const log = require('../log').logger('efsp:facility-config');

/** The facility directory over a set of configs (facility-directory.js), the derived Facilities' roles included. */
function directoryOf(configs) {
  return createFacilityDirectory(configs, { derivedRoles: DERIVED_ROLES });
}

/** Reads and judges one facility file on its own; throws with the file and the reason. */
function loadFacilityFile(file) {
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

/**
 * Reads every discovered facility file, in displayOrder, then the derived Facilities, and judges the set; throws with
 * the file(s) and the reason.
 * @param {NodeJS.ProcessEnv} env
 * @param {Map<string, object>} derived  the derived Facilities' configs (RANGES), appended after the files
 * @returns {{configs: Map<string, object>, files: Map<string, {name: string, readPath: string, writePath: string}>}}
 */
function loadFacilities(env, derived) {
  facilityFiles.checkNoOldFacilityEnv(env);
  frequencyConfig.checkNoStateFile(env);
  const found = facilityFiles.discoverFacilityFiles(env);
  for (const file of facilityFiles.nearMissFacilityFiles(env)) {
    log.warn('not loaded: a facility file name is efsp-facility-<lower-case letters, digits, dashes>.json', { file });
  }
  if (!found.length) {
    throw new Error(`[efsp-facility-config] no facility files (efsp-facility-*.json) in ${dirs(env).configDir} or ${facilityFiles.facilityDir(env)}`);
  }
  const read = found.map(entry => ({ entry, file: entry.readPath, config: loadFacilityFile(entry.readPath) }));
  const clash = facilityFiles.checkAcrossFiles(read, [...DERIVED_FACILITY_IDS]);
  if (clash) throw new Error(`[efsp-facility-config] ${clash}`);
  read.sort((a, b) => a.config.displayOrder - b.config.displayOrder);
  const configs = new Map();
  const files = new Map();
  for (const { entry, config } of read) { configs.set(config.facility, config); files.set(config.facility, entry); }
  for (const [id, config] of derived) configs.set(id, config);
  const across = frequencyConfig.checkAcross(configs);
  if (across) {
    const paths = across.facilityIds.map(id => files.get(id).readPath);
    throw new Error(`[efsp-facility-config] ${paths.join(' and ')}: ${across.detail}`);
  }
  // Every transfer to a role several Positions of a Facility hold has its receivers named (docs/adr/0172 §3).
  const fileOf = (id) => files.get(id).readPath;
  checkTransfers(configs, directoryOf(configs), TRANSFERS, { fileOf });
  const topologyProblem = checkTopology(configs, directoryOf(configs), { fileOf }) || checkTopologyGrants(configs, directoryOf(configs), { fileOf });
  if (topologyProblem) throw new Error(`[efsp-facility-config] ${topologyProblem}`);
  return { configs, files };
}

/**
 * Would replacing one Facility's config with `whole` (already a copy) stop the next start-up? The checks
 * loadFacilities makes, on the candidate set, as a refusal instead of a throw.
 * @returns {{ok: true} | {ok: false, reason: 'VALIDATION_ERROR', detail: string}}
 */
function checkReplacement(configs, files, facilityId, whole) {
  const refuse = (detail) => ({ ok: false, reason: 'VALIDATION_ERROR', detail });
  const check = schema.validateFacilityConfig(whole, facilityId);
  if (!check.ok) return check;
  const frequencyProblem = frequencyConfig.checkFacility(whole);
  if (frequencyProblem) return refuse(frequencyProblem);
  // One Position id, Facility id and displayOrder per file; every transfer's receivers named.
  const candidate = new Map(configs); candidate.set(facilityId, whole);
  const asFiles = [...files].map(([id, entry]) => ({ file: entry.readPath, config: candidate.get(id) }));
  const clash = facilityFiles.checkAcrossFiles(asFiles, [...DERIVED_FACILITY_IDS]);
  if (clash) return refuse(clash);
  const across = frequencyConfig.checkAcross(candidate);
  if (across) return refuse(across.detail);
  const fileOf = (id) => (files.get(id) ? files.get(id).readPath : id);
  try {
    checkTransfers(candidate, directoryOf(candidate), TRANSFERS, { fileOf });
  } catch (e) {
    return refuse(e.message);
  }
  const topologyProblem = checkTopology(candidate, directoryOf(candidate), { fileOf }) || checkTopologyGrants(candidate, directoryOf(candidate), { fileOf });
  if (topologyProblem) return refuse(topologyProblem);
  return { ok: true };
}

/** One Facility's shipped file (config/, never the facility directory), a fresh copy, or undefined. */
function readShippedConfig(env, facilityId) {
  const { configDir } = dirs(env);
  for (const name of fs.readdirSync(configDir).filter(n => facilityFiles.FACILITY_FILE.test(n))) {
    const config = JSON.parse(fs.readFileSync(path.join(configDir, name), 'utf8'));
    if (config.facility === facilityId) return config;
  }
  return undefined;
}

/** Writes one Facility's config to its facility-directory path; a failure is logged, never thrown. */
function persistFacility(entry, config, facilityId) {
  try {
    const target = entry.writePath;
    ensureDirFor(target);
    fs.writeFileSync(target, JSON.stringify(config, null, 2));
  } catch (e) {
    log.warn('failed to persist facility config', { facilityId, error: e.message });
  }
}

module.exports = { directoryOf, loadFacilityFile, loadFacilities, checkReplacement, readShippedConfig, persistFacility };
