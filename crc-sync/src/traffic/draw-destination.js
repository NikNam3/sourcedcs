'use strict';

// Where an overflight is bound for: an airport that lies ahead of the way it leaves by. It never flies there: it goes at the outer edge.
// Pure but for the random numbers it is given.

const { bearingDeg, haversineM } = require('../geo.js');

const M_PER_NM = 1852;
const AHEAD_DEG = 40;
const MIN_BEYOND_NM = 100; // nearer, it would be going down by now

/**
 * @param {() => number} random [0, 1) @param {Record<string, [number, number]>} places settings.js destinations
 * @param {{ lat, lon }[]} fixes its way, two or more
 * @returns {string|null} the ICAO code, null when none lies ahead
 */
function drawDestination(random, places, fixes) {
  const [before, last] = fixes.slice(-2);
  const course = bearingDeg(before.lat, before.lon, last.lat, last.lon);
  const ahead = Object.keys(places).filter((icao) => {
    const [lat, lon] = places[icao];
    const off = Math.abs(((bearingDeg(last.lat, last.lon, lat, lon) - course + 540) % 360) - 180);
    return off <= AHEAD_DEG && haversineM(last.lat, last.lon, lat, lon) >= MIN_BEYOND_NM * M_PER_NM;
  });
  return ahead.length ? ahead[Math.floor(random() * ahead.length)] : null;
}

module.exports = { drawDestination, AHEAD_DEG, MIN_BEYOND_NM };
