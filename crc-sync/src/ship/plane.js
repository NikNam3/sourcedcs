'use strict';

// A plane about a place: NM east (x) and north (y) of it, and back. Pure. North is north everywhere on it; 100 NM away from the
// middle a distance east to west is off by about one part in a hundred, which a ship's route does not notice: it is worked out
// again from where she really is.

const NM_PER_DEGREE = 60; // one degree of latitude

/** @param {{ lat, lon }} middle */
function planeAt(middle) {
  const perLon = Math.cos(middle.lat * Math.PI / 180) * NM_PER_DEGREE;
  return {
    toXY: ({ lat, lon }) => ({ x: (lon - middle.lon) * perLon, y: (lat - middle.lat) * NM_PER_DEGREE }),
    toLatLon: ({ x, y }) => ({ lat: middle.lat + y / NM_PER_DEGREE, lon: middle.lon + x / perLon }),
  };
}

module.exports = { planeAt };
