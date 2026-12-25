'use strict';

// Where a track is taken to be while no return says so (docs/adr/0213): on along its last course at its last speed. Pure.

const { projectPos } = require('../../geo');
const { MS_PER_KT } = require('../../units');

const M_PER_NM = 1852;

/**
 * @param {{ lat: number, lon: number, courseDeg: number|null, groundSpeedKt: number|null }} place the last return's
 * @param {number} ageMs since then
 * @returns {{ lat: number, lon: number }} the same place when its course or speed is not known
 */
function predicted({ lat, lon, courseDeg, groundSpeedKt }, ageMs) {
  if (!Number.isFinite(courseDeg) || !Number.isFinite(groundSpeedKt)) return { lat, lon };
  const [atLat, atLon] = projectPos(lat, lon, courseDeg, groundSpeedKt * MS_PER_KT * ageMs / 1000);
  return { lat: atLat, lon: atLon };
}

/** How far from the predicted place a return may be: what an aircraft can turn away in that time, and no more than the most. */
function searchM(ageMs, { searchNm, searchAccelMs2, searchMaxNm }) {
  const seconds = ageMs / 1000;
  return Math.min(searchMaxNm * M_PER_NM, searchNm * M_PER_NM + searchAccelMs2 * seconds * seconds / 2);
}

module.exports = { predicted, searchM };
