'use strict';

// A filed plan's values at the flight data paths it seeds (DES-V26 §3.3), and how they differ from a posted Strip's.
// The mapping is flight-plan-lookup.js's toPostedSeed (one mapping, never a second); this only names each seed key's
// flight data path. The plan's departure time is not a path here: it is planRef.realDepUtc and the reshift
// (plan-time.js).
// Pure: no store, no clock.

const { toPostedSeed } = require('../flight-plan-lookup');
const { isWakeCategory } = require('../aircraft-data');

/** The provenance a controller's own entry has (flight-data-store.js setField): that path is theirs, not the plan's. */
const CONTROLLER_ENTERED = 'CONTROLLER_ENTERED';

// The one list: each flight data path a plan seeds and the toPostedSeed key it comes from. Its order is the write order
// of an amend (the type before the wake, so the plan's wake wins over the one the type derives).
const SEED_KEY_OF_PATH = Object.freeze([
  ['identity.callsign', 'callsign'],
  ['identity.flightSize', 'flightSize'],
  ['identity.aircraftType', 'aircraftType'],
  ['identity.wakeCategory', 'wakeCategory'],
  ['filed.route', 'route'],
  ['filed.requestedAltitude', 'requestedAltitude'],
  ['filed.departureAirport', 'departureAirport'],
  ['filed.destinationAirport', 'destinationAirport'],
  ['filed.remarks', 'remarks'],
]);

/** Every flight data path a plan may seed: a posted Strip's `fields` are read at these. */
const PLAN_PATHS = Object.freeze(SEED_KEY_OF_PATH.map(([path]) => path));

/** A seed value as the path holds it, or undefined when the plan gives none it can use. */
function usable(path, value) {
  if (path !== 'identity.wakeCategory') return value;
  // A wake that is not an ICAO category: createFlightData replaces it by the type's, so it is no value of the plan's.
  const wake = String(value || '').trim().toUpperCase();
  return isWakeCategory(wake) ? wake : undefined;
}

/**
 * The plan's value per path; a path the plan gives no usable value for (no formation size, a wake that is not an
 * ICAO category, which createFlightData replaces by the type's) is left out, so it never reads as a change.
 * @returns {Object<string, *>}
 */
function planValuesOf(plan) {
  // The departure time is not a path here (planRef.realDepUtc and the reshift), so the seed's is not asked for.
  const seed = toPostedSeed(plan, null);
  const values = {};
  for (const [path, key] of SEED_KEY_OF_PATH) {
    const value = usable(path, seed[key]);
    if (value !== undefined) values[path] = value;
  }
  return values;
}

/**
 * The plan's values that differ from the Strip's, on the paths still the plan's (not entered by a controller).
 * @param {object} plan
 * @param {Object<string, *>} fields the posted flight data's values at these paths
 * @param {Object<string, string>} [provenance] the flight data's provenance
 * @returns {Object<string, *>}
 */
function planChanges(plan, fields, provenance = {}) {
  const changes = {};
  for (const [path, value] of Object.entries(planValuesOf(plan))) {
    if (provenance && provenance[path] === CONTROLLER_ENTERED) continue;
    const shown = fields ? fields[path] : undefined;
    if ((shown ?? '') !== value) changes[path] = value;
  }
  return changes;
}

module.exports = { PLAN_PATHS, CONTROLLER_ENTERED, planValuesOf, planChanges };
