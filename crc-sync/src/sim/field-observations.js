'use strict';

// Every mission airport's observation (V26-PLAN-4A step 3, DES-V26 §7.2): field-weather.js's observeField over the
// mission picture's airports that have an ICAO (the key everything about an airport goes under; never the name), from
// the mission's sim.weather (weather-follower.js). The ATIS loop, the runway in use from the wind and the airport frame
// read it. It is worked out again when the weather or the airports change (a new object), and at most a minute later
// otherwise: the magnetic variation moves with the mission date, and the fog with the mission clock (fog-at.js: the
// weather's fog keys become the one fog of this moment before field-weather.js sees it). No weather: no observation,
// the airport still known.

const { observeField } = require('./field-weather.js');
const { fogAt } = require('./fog-at.js');

const REFRESH_MS = 60_000;

/**
 * @param {object} d
 * @param {() => object|null} d.weather sim.weather's value for this mission, or null
 * @param {() => Array<{ name, icao, lat, lon, elev }>} d.airports the mission picture's airports (elev in metres)
 * @param {(trueDeg: number, lat: number, lon: number) => number|null} d.magneticAt true to magnetic, null when unknown
 * @param {{ now(): number }} d.wallClock
 * @param {{ now(): number }} d.missionClock the mission's Zulu ms, for the fog
 * @returns {{ of(icao): object|null, airportOf(icao): object|null, at(place: { lat, lon, elevM }): object|null, all(): Object<string, object> }}
 */
function createFieldObservations({ weather, airports, magneticAt, wallClock, missionClock }) {
  let memo = { weather: undefined, airports: undefined, at: -Infinity, byIcao: new Map(), observed: {} };

  /** The weather of this moment, its fog the one there is now. */
  const nowOf = (w) => ({ ...w, fog: fogAt(w.fog, missionClock.now()) });
  const observe = (now, { lat, lon, elevM }) => observeField(now, { elevM, lat, lon }, (trueDeg) => magneticAt(trueDeg, lat, lon));

  function current() {
    const w = weather();
    const list = airports() || [];
    const now = wallClock.now();
    if (memo.weather === w && memo.airports === list && now - memo.at < REFRESH_MS) return memo;
    const byIcao = new Map(list.filter(a => a && typeof a.icao === 'string' && a.icao).map(a => [a.icao, a]));
    const observed = {};
    if (w) {
      const now = nowOf(w);
      for (const [icao, a] of byIcao) observed[icao] = observe(now, { lat: a.lat, lon: a.lon, elevM: a.elev ?? 0 });
    }
    memo = { weather: w, airports: list, at: now, byIcao, observed };
    return memo;
  }

  return {
    of: (icao) => current().observed[icao] ?? null,
    airportOf: (icao) => current().byIcao.get(icao) ?? null,
    /** At a place that is no airport: a ship. Worked out each time, since she moves. */
    at(place) {
      const w = weather();
      return w ? observe(nowOf(w), place) : null;
    },
    all: () => ({ ...current().observed }),
  };
}

module.exports = { createFieldObservations };
