'use strict';

// When a field's ATIS is on the air (V26-PLAN-4A step 6, ADR 0189). Pure. It is on while all of these hold, and the first
// that does not is the reason it is off, which the airport panel shows. Whether anybody works the field is not one of
// them: the ATIS runs on an unstaffed field too (the human, 2026-12-21).
//   NO_FREQUENCY       the field has no `<ICAO>/ATIS` record in the SOT (atis/frequencies.js)
//   <weather reason>   no sim.weather for this mission: the follower's reason (sim/weather-follower.js: NO_ANSWER,
//                      the SOT's NONE reason, OTHER_MISSION)
//   NOT_IN_MISSION     the weather is there but the mission has no airport for the field (no elevation, no position)
//   NO_MISSION_TIME    the mission clock runs on wall time (mission-clock.js WALL): never wall time said as Zulu, nor the
//                      fog of the wrong moment
//   NO_VARIATION       the wind is not calm and its magnetic direction is unknown: never the true wind said as magnetic
//   <sky reason>       the sky is unknown (NO_PRESET_RECORD: the mission's cloud preset has no SOT record)
//   NO_RUNWAY_IN_USE   no end of the field is in use (runwayUse): the broadcast must name one (2-9-3 e, f)

/**
 * @param {{ hasFrequency: boolean, observation: object|null, weatherReason: string,
 *   hasMissionTime: boolean, ends: object[] }} i observation: field-weather.js's, null when there is none; ends: world-reads.js endsInUse
 * @returns {string|null} the reason the ATIS is off, or null when it is on
 */
function offAirReason({ hasFrequency, observation, weatherReason, hasMissionTime, ends }) {
  if (!hasFrequency) return 'NO_FREQUENCY';
  const unobserved = unobservedReason({ observation, weatherReason, hasMissionTime });
  if (unobserved !== null) return unobserved;
  if (ends.length === 0) return 'NO_RUNWAY_IN_USE';
  return null;
}

/** Why the field's live observation cannot be reported, in an ATIS or a METAR, or null when it can. */
function unobservedReason({ observation, weatherReason, hasMissionTime }) {
  if (observation === null) return weatherReason === 'OK' ? 'NOT_IN_MISSION' : weatherReason;
  if (!hasMissionTime) return 'NO_MISSION_TIME';
  if (!observation.wind.calm && observation.wind.fromMagnetic === null) return 'NO_VARIATION';
  if (observation.sky.state !== 'OK') return observation.sky.reason;
  return null;
}

module.exports = { offAirReason, unobservedReason };
