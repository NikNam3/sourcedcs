'use strict';

// Who flies a route (docs/superpowers/specs/2026-12-22-center-overflights-design.md §5): airliner or military transport, a type
// that flies the route's levels, a callsign nobody has. Pure but for the random numbers it is given.

const TRIES = 50;

const pick = (random, list) => list[Math.floor(random() * list.length)];

/** The type's flight levels for the direction: FL290, 310, … are odd, FL300, 320, … even. */
function levelsOf({ minFl, maxFl }, rule) {
  const levels = [];
  for (let fl = Math.ceil(minFl / 10) * 10; fl <= maxFl; fl += 10) {
    if (rule === 'ANY' || (rule === 'ODD') === ((fl / 10) % 2 === 1)) levels.push(fl);
  }
  return levels;
}

/**
 * @param {object} d
 * @param {() => number} d.random [0, 1)
 * @param {object} d.settings settings.js
 * @param {{ level: 'ODD'|'EVEN'|'ANY' }} d.route draw-route.js's
 * @param {(callsign: string) => boolean} d.taken whether somebody has the callsign
 * @returns {{ callsign: string, type: string, military: boolean, cruiseKt: number, level: number }|null} `level` in hundreds of
 *   feet; null when TRIES callsigns were all taken
 */
function drawFlight({ random, settings, route, taken }) {
  const military = random() < settings.militaryShare;
  const { type, cruiseKt, ...limits } = pick(random, military ? settings.militaryTypes : settings.civilTypes);
  const level = pick(random, levelsOf(limits, route.level));
  const prefixes = military ? settings.militaryCallsigns : settings.airlines;
  for (let i = 0; i < TRIES; i++) {
    const callsign = `${pick(random, prefixes)}${100 + Math.floor(random() * 900)}`;
    if (!taken(callsign)) return { callsign, type, military, cruiseKt, level };
  }
  return null;
}

module.exports = { drawFlight };
