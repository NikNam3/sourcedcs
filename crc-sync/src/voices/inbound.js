'use strict';

// What the pilot of a flight made to land at a field says of itself (docs/adr/0218), read from its track, its strip and the field:
// how far out it is and where, the ATIS it has, the approach it is on or would like, whether it is established on it, and the runway it
// landed on.

const { bearingDeg, haversineM } = require('../geo.js');
const { isEstablishedOn } = require('../flight/approach-path.js');
const { atisOf, endsInUse } = require('../flight/world-reads.js');
const { onRunway } = require('../flight-runtime/track-geometry.js');

const M_PER_NM = 1852;
const COMPASS = Object.freeze(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
/** Which approach it asks for, the first that is published: one with a glideslope before one without. */
const WANTED = Object.freeze(['ILS', 'TAC', 'LOC']);

/**
 * @param {object} d
 * @param {{ world() }} d.store @param {Function} d.lookupsFor @param {object} d.directory the flight runtime's
 */
function createInbound({ store, lookupsFor, directory }) {
  const trackOf = (id) => lookupsFor(store.world()).aircraft(id);

  function letterAt(field) {
    const atis = atisOf(store.world(), field);
    return atis?.state === 'ON_AIR' ? atis.letter : null;
  }

  /** The approach it asks for: to the one runway end arrivals use, null while that is open or nothing is published. */
  function wanted(field) {
    const world = store.world();
    const ends = endsInUse(world, directory.endsOfField(field)).filter(e => e.use !== 'DEPARTURES').map(e => e.end);
    if (ends.length !== 1) return null;
    const type = WANTED.find(t => lookupsFor(world).procedure(t, ends[0]) !== null);
    return type ? { type, runwayEnd: ends[0], isCleared: false } : null;
  }

  return {
    /** @returns {{ isMissed: boolean, nm: number, dir: string, letter: string|null, approach: { type, runwayEnd, isCleared }|null }|null} null: not on its way to a field */
    of({ id, facts: { lateral } }) {
      const track = trackOf(id);
      if (!track?.landsAt) return null;
      const field = track.landsAt;
      const { threshold } = directory.endGeometry(directory.endsOfField(field)[0]);
      const at = [threshold.lat, threshold.lon, track.lat, track.lon];
      const given = lateral.state === 'APPROACH_CLEARED' ? lateral.values.approach : null;
      return { isMissed: lateral.state === 'MISSED_APPROACH', nm: Math.round(haversineM(...at) / M_PER_NM), dir: COMPASS[Math.round(bearingDeg(...at) / 45) % 8], letter: letterAt(field),
        approach: given ? { type: given.type, runwayEnd: given.runwayEnd, isCleared: true } : wanted(field) };
    },
    /** Established on the approach it is cleared for (P/CG ESTABLISHED), at this moment. False where no chart describes that. */
    isEstablished({ id, facts: { lateral } }) {
      const track = trackOf(id);
      if (lateral.state !== 'APPROACH_CLEARED' || !track || track.courseDeg === null) return false;
      const { type, runwayEnd } = lateral.values.approach;
      const procedure = lookupsFor(store.world()).procedure(type, runwayEnd);
      return procedure !== null && isEstablishedOn({ lat: track.lat, lon: track.lon, course: track.courseDeg }, procedure);
    },
    /** The runway it landed on, `{ end, pos, isOff }`: `pos` works it, `isOff` once it has left it, however it points. Null in the air. */
    landedOn({ id, facts: { surface } }) {
      const track = trackOf(id);
      const end = surface.state === 'LANDED' ? surface.values.runwayEnd : null;
      if (end === null || !track) return null;
      return { end, pos: directory.runwayOwner(directory.fieldOf(end)), isOff: onRunway(directory, track, directory.endGeometry(end).headingTrue) === null };
    },
  };
}

module.exports = { createInbound };
