'use strict';

// The jurisdiction fallback (docs/adr/0125 H142, DES-ROLES §4.3, ADR 0172 §5): the Facility whose airspace is everything
// no JURISDICTION area covers, named by efsp-airspaces.json's top-level `fallbackFacility` (a Facility id, or null: then
// such a point is nobody's and control waits at the boundary). Required: there is no default Facility. Read and checked
// once at start-up (index.js), after the RANGES Positions are derived; a bad value stops start-up naming the file and key.
//
// Its owners are the Facility's Positions whose role owns en-route airspace (authority/fallback-owners.js); a fallback
// Facility with none stops start-up. What VFR gets there is fixed: unclassified, VFR advisories (H173 VQ-B).

const fs = require('fs');
const { FALLBACK_OWNER_ROLES } = require('../authority/fallback-owners');

const KEY = 'fallbackFacility';
const FALLBACK_AIRSPACE_CLASS = null;
const FALLBACK_VFR_SERVICE = 'ADVISORY';

/**
 * The value of `fallbackFacility` in a parsed airspace file. Throws when it is missing or not a non-empty string or null.
 * @param {object} onDisk  the parsed file
 * @param {string} file  its path, for the message
 * @returns {string|null}
 */
function readFallbackFacility(onDisk, file) {
  if (!onDisk || typeof onDisk !== 'object' || Array.isArray(onDisk) || !Object.prototype.hasOwnProperty.call(onDisk, KEY)) {
    throw new Error(`[efsp-airspace-schema] ${file}: ${KEY} is missing: name the Facility whose airspace is everything no area covers, or null for nobody's`);
  }
  const v = onDisk[KEY];
  if (v === null || (typeof v === 'string' && v.length > 0)) return v;
  throw new Error(`[efsp-airspace-schema] ${file}: ${KEY} must be a Facility id or null, not ${JSON.stringify(v)}`);
}

/** The fallback Facility's owning Positions, in the Facility's order: `[]` for null or an unknown Facility. */
function fallbackOwners(id, facilityConfig) {
  if (id === null || !facilityConfig.getFacilityIds().includes(id)) return [];
  return FALLBACK_OWNER_ROLES.flatMap(role => facilityConfig.positionsWithRole(id, role));
}

/**
 * Is `id` a usable fallback? Null when it is (null is), else the problem as text.
 * @param {string|null} id
 * @param {object} facilityConfig  facility-config.js
 * @param {Iterable<string>} derivedIds  the Facilities with no file (RANGES)
 * @returns {string|null}
 */
function checkFallbackFacility(id, facilityConfig, derivedIds) {
  if (id === null) return null;
  if ([...derivedIds].includes(id)) return `${KEY} ${id} is derived from the airspaces, it cannot own the airspace outside them`;
  if (!facilityConfig.getFacilityIds().includes(id)) return `${KEY} ${id} is not a configured Facility`;
  if (!fallbackOwners(id, facilityConfig).length) return `${KEY} ${id} has no Position whose role owns en-route airspace (${FALLBACK_OWNER_ROLES.join(', ')})`;
  return null;
}

/**
 * Reads the airspace file at `paths.read` and returns its checked fallback Facility (or null); throws naming the file.
 * @param {{paths:{read:string}, facilityConfig:object, derivedIds:Iterable<string>}} deps
 */
function loadFallbackFacility({ paths, facilityConfig, derivedIds }) {
  let onDisk;
  try {
    onDisk = JSON.parse(fs.readFileSync(paths.read, 'utf8'));
  } catch (e) {
    throw new Error(`[efsp-airspace-schema] cannot read ${paths.read}: ${e.message}`);
  }
  const id = readFallbackFacility(onDisk, paths.read);
  const bad = checkFallbackFacility(id, facilityConfig, derivedIds);
  if (bad) throw new Error(`[efsp-airspace-schema] ${paths.read}: ${bad}`);
  return id;
}

module.exports = { KEY, FALLBACK_AIRSPACE_CLASS, FALLBACK_VFR_SERVICE, readFallbackFacility, fallbackOwners, checkFallbackFacility, loadFallbackFacility };
