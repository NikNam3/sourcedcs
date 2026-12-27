'use strict';

// The coast of the map that is loaded (ship/sea.js), worked out at the first question after a mission load and kept as long as the
// terrain grid is the same.

const { createSea } = require('../../ship/sea.js');

/** @param {{ grid: object|null }|null} terrainStore src/terrain.js @returns {(lat, lon) => number|null} NM to the nearest coast */
function createCoast(terrainStore) {
  let grid;
  let sea = null;
  return function coastNmAt(lat, lon) {
    const now = terrainStore?.grid ?? null;
    if (sea === null || now !== grid) { grid = now; sea = createSea(now); }
    return sea.coastNm(lat, lon);
  };
}

module.exports = { createCoast };
