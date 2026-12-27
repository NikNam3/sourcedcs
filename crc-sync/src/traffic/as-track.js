'use strict';

// An aircraft of the traffic as the track store holds it (src/tracks.js), whether crc-sync or DCS flies it (dcs-pilot.js): one
// more unit beside those DCS reports, a neutral
// aircraft without a player whose transponder sends its flight's code. `flown`, what it has flown over, is there for whoever
// works out its way (flight/cleared-path.js), `limited` what its pilot is unable to do (limits.js), `landsAt`, null again once it is down,
// `refusedEnds` (landing-ends.js) and `taxisAt`, the field it is moved on our word on the ground of (taxiing.js), `taxisTo` the parking place one that landed goes to, for what its pilot accepts (flight/pilot-word.js). An aircraft keeps true directions and the level its altimeter shows; a track has
// grid directions and metres above the sea, as DCS gives them.

const { isDown } = require('./phase.js');
const { MS_PER_KT } = require('../units');

const M_PER_FT = 0.3048;
const AIRCRAFT = 1;  // DCS group category
const NEUTRAL = 1;   // DCS-gRPC coalition
const LOWEST_M = -500;
const HIGHEST_M = 25000;
const NEAR_M = 0.5;

const norm = (deg) => ((deg % 360) + 360) % 360;

/** The track id of a simulated aircraft: never one of DCS's, which are numbers. */
const trackIdOf = (ac) => `sim:${ac.id}`;

/**
 * The true altitude at which the altimeter shows `levelFt`: the inverse of `pressureAltFt`, by halving the interval.
 * @param {number} levelFt
 * @param {(altM: number) => number|null} pressureAltFt altimetry.js over the weather and the transition altitude
 * @returns {number|null} metres above the sea, null while the altimeter's setting is not known
 */
function altMFor(levelFt, pressureAltFt) {
  let lo = LOWEST_M;
  let hi = HIGHEST_M;
  while (hi - lo > NEAR_M) {
    const mid = (lo + hi) / 2;
    const shown = pressureAltFt(mid);
    if (shown === null) return null;
    if (shown < levelFt) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * @param {object} ac traffic/fly.js's Aircraft
 * @param {{ callsign: string, type: string, code: string|null, refusedEnds?: string[], taxisAt?: string|null, taxisTo?: number|null, openStands?: string[], convergenceAt: (lat, lon) => number|null,
 *   altMFor: (levelFt) => number|null }} d callsign, type and code are the strip's
 * @returns {object} what TrackStore#update takes
 */
function asTrack(ac, { callsign, type, code, refusedEnds = [], taxisAt = null, taxisTo = null, openStands = [], convergenceAt, altMFor: altM }) {
  const gamma = convergenceAt(ac.lat, ac.lon);
  const grid = (deg) => (Number.isFinite(gamma) ? norm(deg - gamma) : null);
  return { id: trackIdOf(ac), callsign, name: null, coalition: NEUTRAL, type, category: AIRCRAFT, player: null,
    lat: ac.lat, lon: ac.lon, alt: altM(ac.levelFt) ?? ac.levelFt * M_PER_FT,
    heading: grid(ac.hdg), course: grid(ac.course), groundSpeed: ac.groundKt * MS_PER_KT, squawk: code, simulated: true, flown: ac.flown, limited: ac.limited ?? null, landsAt: isDown(ac.step) ? null : ac.field, refusedEnds, taxisAt, taxisTo, openStands, approachLeg: ac.approach ?? null };
}

module.exports = { trackIdOf, altMFor, asTrack };
