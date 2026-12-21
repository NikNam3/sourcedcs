'use strict';

// When a field's ATIS is on the air (V26-PLAN-4A step 6, ADR 0189). Pure. It is on while all of these hold, and the first
// that does not is the reason it is off, which the airport panel shows:
//   NOT_STAFFED        no Position of the field's Facility is staffed (an ATIS is the facility's broadcast, 2-9-1)
//   NO_FREQUENCY       the field has no `<ICAO>/ATIS` record in the SOT (atis/frequencies.js)
//   <weather reason>   no sim.weather for this mission: the follower's reason (sim/weather-follower.js: NO_ANSWER,
//                      the SOT's NONE reason, OTHER_MISSION)
//   NOT_IN_MISSION     the weather is there but the mission has no airport for the field (no elevation, no position)
//   NO_VARIATION       the wind is not calm and its magnetic direction is unknown: never the true wind said as magnetic
//   <sky reason>       the sky is unknown (NO_PRESET_RECORD: the mission's cloud preset has no SOT record)
//   NO_RUNWAY_IN_USE   no end of the field is in use (runwayUse): the broadcast must name one (2-9-3 e, f)

/**
 * @param {{ staffed: boolean, hasFrequency: boolean, observation: object|null, weatherReason: string,
 *   ends: object[] }} i observation: field-weather.js's, null when there is none; ends: world-reads.js endsInUse
 * @returns {string|null} the reason the ATIS is off, or null when it is on
 */
function offAirReason({ staffed, hasFrequency, observation, weatherReason, ends }) {
  if (!staffed) return 'NOT_STAFFED';
  if (!hasFrequency) return 'NO_FREQUENCY';
  if (observation === null) return weatherReason === 'OK' ? 'NOT_IN_MISSION' : weatherReason;
  if (!observation.wind.calm && observation.wind.fromMagnetic === null) return 'NO_VARIATION';
  if (observation.sky.state !== 'OK') return observation.sky.reason;
  if (ends.length === 0) return 'NO_RUNWAY_IN_USE';
  return null;
}

module.exports = { offAirReason };
