'use strict';

// Which DCS unit is which ship, and what the track store says of a unit in the units the measuring takes: true degrees, knots.
// A ship is the one unit of her type (`dcsType`, facility/schema-ships.js). Two of a type are none, never a first match; said once.

const { MS_PER_KT } = require('../../units');
const { norm } = require('../nav.js');

const SHIP = 4; // DCS unit categories (grpc-client.js)
const AIRPLANE = 1;
const knots = (ms) => (Number.isFinite(ms) ? ms / MS_PER_KT : null);

/** @param {(lat, lon) => number|null} convergenceAt @returns {object|null} null while the map's grid is unknown */
function measured(track, convergenceAt) {
  const gamma = convergenceAt(track.lat, track.lon);
  if (gamma === null) return null;
  const trueDeg = (deg) => (Number.isFinite(deg) ? norm(deg + gamma) : null);
  return { unit: Number(track.id), lat: track.lat, lon: track.lon, altM: track.alt, headingDeg: trueDeg(track.heading), courseDeg: trueDeg(track.course),
    kt: knots(track.groundSpeed), climbMs: Number.isFinite(track.verticalSpeed) ? track.verticalSpeed : 0, sampledAt: track.sampledAt ?? null };
}

function createFinder({ directory, log }) {
  const said = new Set();
  return {
    /** Her track, or null. */
    trackOf(ship, tracks) {
      const type = directory.dcsTypeOf(ship);
      const hers = tracks.filter(t => t.category === SHIP && t.type === type);
      if (hers.length > 1 && !said.has(ship)) log.warn('several ships of one type: which one is meant is not known, so none is measured', { ship, type, units: hers.map(t => t.name) });
      if (hers.length > 1) said.add(ship); else said.delete(ship);
      return hers.length === 1 ? hers[0] : null;
    },
    /** The short name her file gives an escort, or null. */
    escortIdOf: (ship, track) => Object.entries(directory.steeringOf(ship)?.escorts ?? {}).find(([, name]) => name === track.name)?.[0] ?? null,
    /** No ship of her type is in the picture: not one, not two. */
    isNowhere: (ship, tracks) => !tracks.some(t => t.category === SHIP && t.type === directory.dcsTypeOf(ship)),
    /** Her escorts: those her file names (`steering.escorts`, each in a group of her own), else the other ships of her DCS group. */
    escortsOf(ship, her, tracks) {
      const steering = directory.steeringOf(ship);
      const others = tracks.filter(t => t.category === SHIP && t.id !== her.id);
      if (steering) return others.filter(t => Object.values(steering.escorts).includes(t.name));
      return her.group === null ? [] : others.filter(t => t.group === her.group);
    },
    /** The airplanes of her side: a helicopter is never a ship aircraft (the rescue helicopter). */
    jetsOf: (her, tracks) => tracks.filter(t => t.category === AIRPLANE && t.coalition === her.coalition),
  };
}

module.exports = { createFinder, measured };
