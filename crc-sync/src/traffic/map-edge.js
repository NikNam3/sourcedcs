'use strict';

// How far inside the DCS map a place is (docs/superpowers/specs/2026-12-22-center-overflights-design.md §6): the map is the
// rectangle `terrainExtent` of the theater's SOT record, in DCS metres. Pure. Who flies where is dcs-pilot.js's.

const { toMap } = require('../transverse-mercator.js');

const M_PER_NM = 1852;

/**
 * @param {{ tm?: object, terrainExtent?: { xMin, xMax, zMin, zMax } }|null} theater the entry of theaters.js
 * @param {{ lat, lon }} place
 * @returns {number} NM to the nearest edge, below 0 outside; -Infinity where the theater has no extent: nowhere is inside
 */
function insideMapNm(theater, { lat, lon }) {
  const { tm, terrainExtent: map } = theater ?? {};
  if (!tm || !map) return -Infinity;
  const { x, z } = toMap(tm, lat, lon);
  return Math.min(x - map.xMin, map.xMax - x, z - map.zMin, map.zMax - z) / M_PER_NM;
}

module.exports = { insideMapNm };
