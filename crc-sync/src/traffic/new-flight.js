'use strict';

// What every new aircraft has to be, an overflight (spawner.js) or an arrival (arrivals-spawner.js): a callsign nobody has, nobody at
// its level near its place, and first in a Center an automatic controller works.

const { haversineM } = require('../geo.js');
const { callsignOf, callsignHolder } = require('../flight/engine/callsigns.js');

const M_PER_NM = 1852;
const NEAR_NM = 15;
const LEVEL_FT = 1000;

/**
 * @param {{ store: { world() }, trackStore: { getAll() }, whoWorks: (pos) => string, hasOpenPlan: (callsign) => boolean,
 *   geometry: { pressureAltFt(altM) } }} d spawner.js's
 */
function createNewFlight({ store, trackStore, whoWorks, hasOpenPlan, geometry }) {
  return {
    isTaken: (callsign) => callsignHolder(store.world(), callsign) !== null || hasOpenPlan(callsign)
      || trackStore.getAll().some(t => callsignOf(t.callsign) === callsign),
    isClear: (start, levelFt) => trackStore.getAll().every(t => haversineM(start.lat, start.lon, t.lat, t.lon) >= NEAR_NM * M_PER_NM
      || Math.abs((geometry.pressureAltFt(t.alt) ?? levelFt) - levelFt) >= LEVEL_FT),
    /** The Position that has it first, or null: none, more than one, or not an automatic one. */
    firstOf([first]) {
      const [owner, ...more] = first.ownerPositionIds;
      return owner !== undefined && !more.length && whoWorks(owner) === 'AUTOMATIC' ? owner : null;
    },
  };
}

module.exports = { createNewFlight };
