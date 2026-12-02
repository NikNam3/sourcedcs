'use strict';

// The facility file's topology keys (docs/adr/0172 §4, docs/wip/DES-ROLES.md §4.2, §4.2a): who a Position hands a
// departure to in another Facility, who may hand it an arrival, its TOFI partners, and who is offered its hat.
//
//   "departureHandoff": { <own Position>: <Position> | [<Position>, ...] }   another Facility's
//   "arrivalFrom":      { <own Position>: [<Position>, ...] }                another Facility's
//   "tofiPartners":     { <own Position>: [<Position>, ...] }                another Facility's, a TOFI counterpart role
//   "consolidation":    { <own Position>: [<Position>, ...] }                any Facility's, never itself (existing key)
//
// Two checks, like facility-schema-receivers.js. checkTopologyShape is per file (facility-schema.js calls it): each key
// optional, an object of non-empty id lists (departureHandoff may name one id). checkTopology is across the loaded files
// (facility-config.js, at load() and in setFacilityConfig): every key is a Position of its file, every name a Position
// some Facility has, not a range Position, not twice in one list, of another Facility (consolidation excepted), and a
// TOFI partner holds a role TOFI_COUNTERPARTS pairs with the key's. Strict (docs/adr/0095): the first failure stops start-up.

const { ROLES } = require('./authority/roles');
const { TOFI_COUNTERPARTS } = require('./authority');

/** The topology keys whose names must be another Facility's Positions. */
const CROSS_FACILITY_KEYS = Object.freeze(['departureHandoff', 'arrivalFrom', 'tofiPartners']);

const _isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const _isIdList = (v) => Array.isArray(v) && v.length > 0 && v.every(id => typeof id === 'string' && id);

/** One entry as a list: a departureHandoff string is a one-item list. */
const asList = (entry) => (typeof entry === 'string' ? [entry] : entry);

/**
 * @param {object} candidate  a facility file
 * @returns {string|null} null when the three keys are well formed (or absent), else the reason
 */
function checkTopologyShape(candidate) {
  for (const key of CROSS_FACILITY_KEYS) {
    const map = candidate[key];
    if (map === undefined) continue;
    if (!_isObject(map)) return `${key} must be an object { <own Position>: [<Position of another Facility>, ...] } (docs/adr/0172 §4)`;
    for (const [from, entry] of Object.entries(map)) {
      const oneId = key === 'departureHandoff' && typeof entry === 'string' && entry;
      if (!oneId && !_isIdList(entry)) {
        return `${key}.${from} must be a non-empty list of Position ids${key === 'departureHandoff' ? ' (or one id)' : ''}, not ${JSON.stringify(entry)}`;
      }
    }
  }
  return null;
}

/** The first problem with one entry `key.from` of Facility `facilityId`, or null. */
function _entryProblem(key, from, ids, facilityId, directory) {
  const where = `${key}.${from}`;
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) return `${where} names ${id} twice`;
    seen.add(id);
    const at = directory.facilityOf(id);
    if (at === null) return `${where} names ${id}, which no Facility has`;
    if (directory.roleOf(id) === ROLES.RANGE) return `${where} names ${id}, a range Position (a range works no Strips)`;
    if (key === 'consolidation') {
      if (id === from) return `${where} names itself`;
      continue;
    }
    if (at === facilityId) return `${where} names ${id}, a Position of the same Facility (${key} names another Facility's Positions)`;
    if (key === 'tofiPartners') {
      const mine = directory.roleOf(from);
      const theirs = directory.roleOf(id);
      if (!(TOFI_COUNTERPARTS[mine] || []).includes(theirs)) return `${where} names ${id}: ${mine} and ${theirs} are not TOFI counterparts`;
    }
  }
  return null;
}

/**
 * @param {Map<string, object>} configs  every loaded Facility, by id (RANGES included)
 * @param {{roleOf: Function, facilityOf: Function}} directory  facility-directory.js, built from `configs`
 * @param {{fileOf?: (facilityId: string) => string}} [opts]  the file a Facility was read from, for the message
 * @returns {string|null} the first failure, `<file>: <key>.<from> names <id>, ...`, or null
 */
function checkTopology(configs, directory, { fileOf = (id) => id } = {}) {
  for (const [facilityId, config] of configs) {
    const positions = new Set(config.positions);
    for (const key of [...CROSS_FACILITY_KEYS, 'consolidation']) {
      const map = _isObject(config[key]) ? config[key] : {};
      for (const [from, entry] of Object.entries(map)) {
        const fail = (detail) => `${fileOf(facilityId)}: ${detail} (docs/adr/0172 §4)`;
        if (!positions.has(from)) return fail(`${key} names ${from}, which is not a Position of this file`);
        const problem = _entryProblem(key, from, asList(entry), facilityId, directory);
        if (problem) return fail(problem);
      }
    }
  }
  return null;
}

module.exports = { checkTopologyShape, checkTopology, asList, CROSS_FACILITY_KEYS };
