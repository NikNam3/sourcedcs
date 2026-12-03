'use strict';

// A filed plan's values at the flight data paths it seeds (DES-V26 §3.3), and how they differ from a posted Strip's.
// The mapping is flight-plan-lookup.js's toPostedSeed (one mapping, never a second); this names the paths. The plan's
// departure time is not a path here: it is planRef.realDepUtc and the reshift (plan-time.js).
// Pure: no store, no clock.

const { toFlightDataFiledSeed } = require('../flight-plan-lookup');
const { isWakeCategory } = require('../aircraft-data');

/** The provenance a controller's own entry has (flight-data-store.js setField): that path is theirs, not the plan's. */
const CONTROLLER_ENTERED = 'CONTROLLER_ENTERED';

/**
 * The plan's value per path; a path the plan gives no usable value for (no formation size, a wake that is not an
 * ICAO category, which createFlightData replaces by the type's) is left out, so it never reads as a change.
 * @returns {Object<string, *>}
 */
function planValuesOf(plan) {
  const seed = toFlightDataFiledSeed(plan);
  const values = {
    'identity.callsign': (plan && plan.aircraftId) || '',
    'identity.aircraftType': seed.aircraftType,
    'filed.route': seed.route,
    'filed.requestedAltitude': seed.requestedAltitude,
    'filed.departureAirport': seed.departureAirport,
    'filed.destinationAirport': seed.destinationAirport,
    'filed.remarks': seed.remarks,
  };
  const size = Number(plan && plan.numAircraft);
  if (Number.isInteger(size) && size > 0) values['identity.flightSize'] = size;
  const wake = String(seed.wakeCategory || '').trim().toUpperCase();
  if (isWakeCategory(wake)) values['identity.wakeCategory'] = wake;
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

module.exports = { planValuesOf, planChanges };
