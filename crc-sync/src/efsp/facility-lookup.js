'use strict';

// The two helpers every facility-config getter module reads the live configs with (facility-config.js). Pure.

/** A deep copy of plain JSON data: a getter never hands out the live config. */
function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

/**
 * One Facility's live config; throws on a missing or unknown id (no default Facility, DES-ROLES §4.4).
 * @param {Map<string, object>} configs
 */
function configOf(configs, facilityId) {
  const config = facilityId == null ? undefined : configs.get(facilityId);
  if (!config) throw new Error('facility-config: unknown Facility: ' + facilityId);
  return config;
}

module.exports = { deepClone, configOf };
