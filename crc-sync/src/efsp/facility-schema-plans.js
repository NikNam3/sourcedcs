'use strict';

// The facility file's plan keys (DES-V26 §3.1-3.2): which departure fields a Facility receives filed plans for, and
// when they post and purge.
//
//   "planFields": ["LTAH", "CVN-72", "*"]   optional; ICAO codes, ship names (upper case, up to 32 characters) or "*"
//   "planPostLeadMin": 45                     optional, 1-1440: a plan posts this long before its proposed time
//   "planPurgeMin": 120                       optional, 1-1440: a plan this long past its proposed time is purged
//
// planFields absent: the Facility's own tower field, `runwayStatus.airportIcao`, when it has an LC; else none. An
// empty list receives nothing. "*" is every field no other file names; exactly one file in the deployment carries it
// whenever any file receives a field (without a catch-all a plan could vanish). A field named by two files, or two "*",
// stops start-up too.
//
// Two checks, like facility-schema-receivers.js: validatePlanKeys is per file (facility-schema.js calls it),
// checkPlanFieldsAcross is across the loaded files (facility-files.js checkAcrossFiles, at load and in
// setFacilityConfig). Pure.

const { ROLES } = require('./authority/roles');

const CATCH_ALL = '*';
const PLAN_POST_LEAD_MIN = 45;
const PLAN_PURGE_MIN = 120;
const FIELD_MAX = 32;
// Upper case, as the SOT stores depAerodrome: a lower-case entry would never match a plan.
const FIELD = /^[A-Z0-9][A-Z0-9 _-]{0,31}$/;

const _own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** @returns {string|null} a problem naming the key, or null */
function validatePlanKeys(candidate) {
  if (candidate.planFields !== undefined) {
    const list = candidate.planFields;
    if (!Array.isArray(list)) return 'planFields must be a list of ICAO codes, ship names or "*"';
    const seen = new Set();
    for (const field of list) {
      if (field !== CATCH_ALL && !(typeof field === 'string' && FIELD.test(field))) {
        return `planFields ${JSON.stringify(field)} is not a field: an ICAO code or a ship name in upper case, at most ${FIELD_MAX} characters, or "*"`;
      }
      if (seen.has(field)) return `planFields names ${JSON.stringify(field)} twice`;
      seen.add(field);
    }
  }
  for (const key of ['planPostLeadMin', 'planPurgeMin']) {
    const v = candidate[key];
    if (v !== undefined && !(Number.isInteger(v) && v >= 1 && v <= 1440)) return `${key} must be a whole number of minutes, 1 to 1440`;
  }
  return null;
}

/**
 * The fields a facility file receives plans for, "*" included when it names it.
 * @param {object} config
 * @param {boolean} [hasLc]  whether the Facility has an LC (default: from its positionRoles)
 * @returns {string[]}
 */
function planFieldsOf(config, hasLc = Object.values(config.positionRoles || {}).includes(ROLES.LC)) {
  if (_own(config, 'planFields')) return config.planFields;
  const icao = config.runwayStatus && config.runwayStatus.airportIcao;
  return hasLc && typeof icao === 'string' && icao ? [icao] : [];
}

/** The file's lead and purge minutes, the defaults filled in. */
function planTimesOf(config) {
  return {
    leadMin: config.planPostLeadMin ?? PLAN_POST_LEAD_MIN,
    purgeMin: config.planPurgeMin ?? PLAN_PURGE_MIN,
  };
}

/**
 * @param {Array<{file: string, config: object}>} loaded
 * @returns {string|null} the problem, naming the file(s), or null
 */
function checkPlanFieldsAcross(loaded) {
  const at = new Map();
  let firstReceiver = null;
  for (const { file, config } of loaded) {
    for (const field of planFieldsOf(config)) {
      if (at.has(field)) return `planFields ${field === CATCH_ALL ? '"*"' : field} is in both ${at.get(field)} and ${file}`;
      at.set(field, file);
      if (field !== CATCH_ALL && !firstReceiver) firstReceiver = { field, file };
    }
  }
  if (firstReceiver && !at.has(CATCH_ALL)) {
    return `planFields ${firstReceiver.field} is received by ${firstReceiver.file}, but no facility file names "*": every field no file names needs a catch-all, or a plan could vanish (DES-V26 §3.1)`;
  }
  return null;
}

module.exports = { CATCH_ALL, PLAN_POST_LEAD_MIN, PLAN_PURGE_MIN, validatePlanKeys, planFieldsOf, planTimesOf, checkPlanFieldsAcross };
