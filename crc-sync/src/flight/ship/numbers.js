'use strict';

// A ship's numbers as they are now (facts/place/ship-numbers.js), magnetic, 1 to 360. Pure.
//   marshalDegOf(world, ship, lookups)   the marshal radial: set by hand, else opposite the final bearing (CV NATOPS 6.4.1); null while she is not on
//                                        the wind and nobody has set it
//   numbersOf(world, ship, lookups)      { finalDeg, marshalDeg }, for her controllers (flight-runtime/wire/ship-view.js)

const compass = (deg) => ((Math.round(deg) + 359) % 360 + 360) % 360 + 1;

function marshalDegOf(world, ship, lookups) {
  const { marshalDeg } = world.places[ship].facts.shipNumbers.values;
  const final = lookups.finalBearing(ship);
  if (marshalDeg !== null) return marshalDeg;
  return final === null ? null : compass(final + 180);
}

function numbersOf(world, ship, lookups) {
  const final = lookups.finalBearing(ship);
  return { finalDeg: final === null ? null : compass(final), marshalDeg: marshalDegOf(world, ship, lookups) };
}

module.exports = { marshalDegOf, numbersOf };
