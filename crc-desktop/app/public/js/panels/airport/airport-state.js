'use strict';

// The last airport-state message (crc-sync ws-hub.js, docs/adr/0189): each mission airport's observation by ICAO
// (crc-sync sim/field-weather.js), the weather answer's reason (`OK` or why there is none), and each field's reason its
// ATIS is off the air. app.js writes it; the airport panel and the map's airport popup read it. A leaf: imports nothing.
// The ATIS frequency records of the same message are atis-freqs.js's.

let _state = { observations: {}, weather: null, atisOff: {} };

/** An airport-state message replaces what was kept; null forgets it (a new connection). */
export function setAirportState(msg) {
  _state = {
    observations: msg && msg.observations && typeof msg.observations === 'object' ? msg.observations : {},
    weather: msg && typeof msg.weather === 'string' ? msg.weather : null,
    atisOff: msg && msg.atisOff && typeof msg.atisOff === 'object' ? msg.atisOff : {},
  };
}

/** @returns {object|null} the airport's observation, by its ICAO */
export function observationOf(icao) { return (icao && _state.observations[icao]) || null; }

/** @returns {string|null} `OK`, why crc-sync has no weather for this mission, or null before the first message */
export function weatherReason() { return _state.weather; }

/** @returns {string|null} why the field's ATIS is off the air, or null when it is on (or not a field) */
export function atisOffReason(field) { return _state.atisOff[field] ?? null; }
