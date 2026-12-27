'use strict';

// Plain geometry on one sphere, shared by everything server-side that measures the earth: distance, the initial bearing,
// and the point at a bearing and distance. Degrees true, metres.

const GROUND_RADIUS_M = 5000;
const GROUND_AGL_M    = 50;

const EARTH_RADIUS_M = 6371000;
const RAD = Math.PI / 180;

function haversineM(lat1, lon1, lat2, lon2) {
  const R  = EARTH_RADIUS_M;
  const phi1 = lat1 * Math.PI / 180, phi2 = lat2 * Math.PI / 180;
  const dPhi = (lat2 - lat1) * Math.PI / 180;
  const dLambda = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** The initial great-circle bearing from the first point to the second, [0, 360). */
function bearingDeg(lat1, lon1, lat2, lon2) {
  const phi1 = lat1 * RAD, phi2 = lat2 * RAD;
  const dLambda = (lon2 - lon1) * RAD;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return ((Math.atan2(y, x) / RAD) % 360 + 360) % 360;
}

/** The great-circle destination `distM` from a point on true bearing `bearing`: [lat, lon]. */
function projectPos(lat, lon, bearing, distM) {
  const phi1 = lat * RAD, lambda1 = lon * RAD;
  const theta = bearing * RAD;
  const delta = distM / EARTH_RADIUS_M;
  const phi2 = Math.asin(Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta));
  const lambda2 = lambda1 + Math.atan2(
    Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
    Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2),
  );
  return [phi2 / RAD, ((lambda2 / RAD + 540) % 360) - 180];
}

/**
 * An aircraft within 5 km of an airfield and under 50 m above it. A radar
 * masking heuristic (docs/adr/0047), not a definition of "airborne".
 */
function checkOnGround(track, missionData) {
  if (!missionData || !missionData.airports) return false;
  if (track.category !== 1 && track.category !== 2) return false;
  for (const ap of missionData.airports) {
    if (!ap.lat || !ap.lon) continue;
    const distM = haversineM(track.lat, track.lon, ap.lat, ap.lon);
    if (distM < GROUND_RADIUS_M) {
      const agl = track.alt - (ap.elev || 0);
      if (agl < GROUND_AGL_M) return true;
    }
  }
  return false;
}

const DECK_RADIUS_M = 180; // a carrier's bow is 168 m from her middle
const DECK_TOP_M = 35;     // her deck lies 20 m up; a jet stands on it 2 m higher

/** An aircraft as low as one that stands on a ship's deck, over that ship. @param {Array} ships the tracks that are ships */
const isOnDeck = (track, ships) => ships.some(s => track.alt - s.alt < DECK_TOP_M && haversineM(track.lat, track.lon, s.lat, s.lon) < DECK_RADIUS_M);

module.exports = { EARTH_RADIUS_M, haversineM, bearingDeg, projectPos, checkOnGround, isOnDeck };
