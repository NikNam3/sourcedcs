'use strict';

// A coasting track as a scope is sent it (docs/adr/0213): the flight's label where the track is taken to be, with no return
// behind it, so no code and no altitude. It goes to the controllers at the radars the track is made of, and to an ATC scope only.

const { WIRE_KEYS } = require('./presentation');

/** What a coasting contact carries: a contact's keys and `coast`, the contact its last return came from. */
const COAST_KEYS = [...WIRE_KEYS, 'coast'];

function wireOf({ id, lat, lon, at, target, callsign, type }) {
  return { id, lat, lon, domain: 'AIR', onGround: false, illuminatedAt: at, sources: [], iffState: 'bogey', iffOverride: null,
    label: { callsign, source: 'FLIGHT_DATA', tag: null, trackNumber: null }, type, ssr: null, altitude: null, dl: null,
    scheme: 'ATC', coast: target }; // the draw scheme (docs/adr/0088)
}

/**
 * @param {object[]} coasting flight-runtime/tracker's `coasting()`
 * @param {{ coverage: { conflictAlert: boolean }, radarById: Map<string, object> }} session the hub's
 * @returns {Map<string, object>} contact id -> what is sent
 */
function coastContactsFor(coasting, session) {
  const radars = session.radarById || new Map();
  if (!session.coverage?.conflictAlert) return new Map();
  return new Map(coasting.filter(c => [...c.radarIds].some(id => radars.has(id))).map(c => [c.id, wireOf(c)]));
}

module.exports = { coastContactsFor, COAST_KEYS };
