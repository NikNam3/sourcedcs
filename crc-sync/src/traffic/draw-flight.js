'use strict';

// Who flies a route (docs/superpowers/specs/2026-12-22-center-overflights-design.md §5): airliner or military transport, whose it
// is, a type that they have in their paint and that flies the route's levels, a callsign nobody has. Pure but for the random numbers it is given.

const TRIES = 50;

const pick = (random, list) => list[Math.floor(random() * list.length)];

/** Three digits; two behind a name of five letters, as a fighter has it: a callsign has seven characters at most (ICAO Doc 4444, flight plan item 7). */
const numberFor = (prefix, random) => (prefix.length > 4 ? 11 + Math.floor(random() * 89) : 100 + Math.floor(random() * 900));

/** The type's flight levels for the direction: FL290, 310, … are odd, FL300, 320, … even. */
function levelsOf({ minFl, maxFl }, rule) {
  const levels = [];
  for (let fl = Math.ceil(minFl / 10) * 10; fl <= maxFl; fl += 10) {
    if (rule === 'ANY' || (rule === 'ODD') === ((fl / 10) % 2 === 1)) levels.push(fl);
  }
  return levels;
}

/**
 * One of `types` and one of `callsigns` that flies it; null when TRIES callsigns were all taken.
 * @param {{ random: () => number, callsigns: string[], types: object[], level: 'ODD'|'EVEN'|'ANY', taken: (callsign: string) => boolean }} d
 */
function drawOf({ random, callsigns, types, level, taken }) {
  for (let i = 0; i < TRIES; i++) {
    const prefix = pick(random, callsigns);
    const callsign = `${prefix}${numberFor(prefix, random)}`;
    if (taken(callsign)) continue;
    const { type, cruiseKt, dcsType, fuelKg, paints, ...limits } = pick(random, types.filter(t => Object.hasOwn(t.paints, prefix)));
    return { callsign, type, cruiseKt, level: pick(random, levelsOf(limits, level)), dcsType, fuelKg, paint: paints[prefix] };
  }
  return null;
}

/**
 * @param {object} d
 * @param {() => number} d.random [0, 1)
 * @param {object} d.settings settings.js
 * @param {{ level: 'ODD'|'EVEN'|'ANY' }} d.route draw-route.js's
 * @param {(callsign: string) => boolean} d.taken whether somebody has the callsign
 * @returns {{ callsign: string, type: string, military: boolean, cruiseKt: number, level: number,
 *   dcsType: string, fuelKg: number, paint: string }|null} `level` in hundreds of
 *   feet; null when TRIES callsigns were all taken
 */
function drawFlight({ random, settings, route, taken }) {
  const military = random() < settings.militaryShare;
  const [callsigns, types] = military ? [settings.militaryCallsigns, settings.militaryTypes] : [settings.airlines, settings.civilTypes];
  const flight = drawOf({ random, callsigns, types, level: route.level, taken });
  return flight && { ...flight, military };
}

/** A type for a field's arrivals, one of `rule.types` (settings.js arrivals), with `military`. */
function drawArrivalType({ random, settings, rule }) {
  const type = pick(random, rule.types);
  const civil = settings.civilTypes.find(t => t.type === type);
  return civil ? { ...civil, military: false } : { ...[...settings.militaryTypes, ...settings.arrivalTypes].find(t => t.type === type), military: true };
}

/** An arrival of that type, whoever has it in their paint: drawFlight's, or null. */
function drawArrival({ random, type: { military, ...type }, level, taken }) {
  const flight = drawOf({ random, callsigns: Object.keys(type.paints), types: [type], level, taken });
  return flight && { ...flight, military };
}

module.exports = { drawFlight, drawArrivalType, drawArrival };
