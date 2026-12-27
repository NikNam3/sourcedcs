'use strict';

// A ship's numbers as they are now (facts/place/ship-numbers.js), magnetic, 1 to 360. Pure.
//   marshalDegOf(world, ship, lookups)   the marshal radial: set by hand, else opposite the final bearing (CV NATOPS 6.4.1); null while she is not on
//                                        the wind and nobody has set it
//   numbersOf(world, ship, lookups, deckDeg)   { finalDeg, brcDeg, marshalDeg }, for her controllers (flight-runtime/wire/ship-view.js)

const compass = (deg) => ((Math.round(deg) + 359) % 360 + 360) % 360 + 1;

function marshalDegOf(world, ship, lookups) {
  const { marshalDeg } = world.places[ship].facts.shipNumbers.values;
  const final = lookups.finalBearing(ship);
  if (marshalDeg !== null) return marshalDeg;
  return final === null ? null : compass(final + 180);
}

/** @param {number} deckDeg how far her landing area points left of her bow: the base recovery course is so much right of the final bearing */
function numbersOf(world, ship, lookups, deckDeg) {
  const final = lookups.finalBearing(ship);
  return { finalDeg: final === null ? null : compass(final), brcDeg: final === null ? null : compass(final + deckDeg), marshalDeg: marshalDegOf(world, ship, lookups) };
}

module.exports = { marshalDegOf, numbersOf };
