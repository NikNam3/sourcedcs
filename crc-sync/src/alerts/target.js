'use strict';

// A picture track as the field alerts read it (STATE-MODEL-PLAN-S4-ALERTS Tasks 12, 14): where it is, its height above
// the field whose footprint holds it (surveillance/airborne.js footprintElevationM; null beyond every footprint), whether that
// is above LOW_AGL_FT, its ground speed in knots and its true course (grid + the theater's convergence; null without
// one). Unknown is null, never a guess.

const { footprintElevationM } = require('../surveillance/airborne.js');
const { norm } = require('../flight-runtime/nav.js');

const M_PER_FT = 0.3048;
const KT_PER_MS = 3600 / 1852;
const LOW_AGL_FT = 100;

/**
 * @param {object} track src/tracks.js
 * @param {{ missionData: object|null, convergenceAt: (lat, lon) => number|null }} ctx
 */
function targetOf(track, { missionData, convergenceAt }) {
  const elev = footprintElevationM(track, missionData);
  const aglFt = elev === null || !Number.isFinite(track.alt) ? null : (track.alt - elev) / M_PER_FT;
  const gamma = Number.isFinite(track.course) ? convergenceAt(track.lat, track.lon) : null;
  return {
    trackId: String(track.id), lat: track.lat, lon: track.lon, aglFt,
    airborne: aglFt === null ? null : aglFt > LOW_AGL_FT,
    groundSpeedKt: Number.isFinite(track.groundSpeed) ? track.groundSpeed * KT_PER_MS : null,
    courseTrue: Number.isFinite(gamma) ? norm(track.course + gamma) : null,
  };
}

module.exports = { targetOf, LOW_AGL_FT };
