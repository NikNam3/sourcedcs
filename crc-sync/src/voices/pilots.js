'use strict';

// The simulated pilots as the voices see them (docs/adr/0196), read from the strips and tracks when asked, nothing kept:
//   positionOf   the Position a pilot talks to: the one the flight was sent to, else the one that holds it; null on an outside
//                frequency
//   isHeard      a human works there (flight-runtime/who-works.js); a pilot talks to nobody else
//   channelOf    that Position's frequency for the pilot: civil and military each on the band of the settings, with one band only
//                on that one; null when the SOT has none for it
//   wordsFor     what phrases.js wants to know about the flight, `altFt` the altitude the pilot speaks of

const { bandOf } = require('../radio/bands');
const { spokenCallsign, spokenName, spokenPlace, spokenPosition } = require('./words.js');

/**
 * @param {object} d
 * @param {{ world() }} d.store @param {Function} d.lookupsFor @param {{ facilityOf, roleOf }} d.directory the flight runtime's
 * @param {(pos) => string} d.whoWorks
 * @param {(facilityId) => Record<string, { mhz: number }[]>} d.positionFrequencies frequencies/service-frequencies.js
 * @param {() => number|null} d.transitionAltFt
 * @param {(icao: string) => string|null} d.airportName the name of an airport's code, null for any other word
 * @param {object} d.settings settings.js
 */
function createPilots({ store, lookupsFor, directory, whoWorks, positionFrequencies, transitionAltFt, airportName, settings }) {
  const trackOf = (id) => lookupsFor(store.world()).aircraft(id);
  const isPilot = (f) => f?.life.state === 'ACTIVE' && trackOf(f.id)?.simulated === true;
  const voiceOf = (flight) => (flight.aircraft.military ? settings.military : settings.civil);

  function mhzOf(flight, pos) {
    const rows = (positionFrequencies(directory.facilityOf(pos))[pos] ?? []).filter(r => bandOf(r.mhz) !== null);
    return (rows.find(r => bandOf(r.mhz) === voiceOf(flight).band) ?? rows[0])?.mhz ?? null;
  }

  return {
    voiceOf,
    trackOf,
    /** The flight when a simulated pilot flies it, else null. */
    get: (id) => { const f = store.world().flights[id]; return isPilot(f) ? f : null; },
    all: () => Object.values(store.world().flights).filter(isPilot),
    positionOf: ({ frequency, control }) => (frequency.values.outside ? null : frequency.values.position ?? control.values.holder ?? null),
    isHeard: (pos) => pos !== null && whoWorks(pos) === 'HUMAN',
    channelOf(flight, pos) {
      const mhz = mhzOf(flight, pos);
      return mhz === null ? null : `${Math.round(mhz * 1000)}:AM`;
    },
    /** How high the altimeter shows the aircraft, null when that is not known. */
    altFtOf(flight) {
      const track = trackOf(flight.id);
      return track?.modeCFt ?? track?.altFt ?? null;
    },
    wordsFor(flight, altFt) {
      return { transitionAltFt: transitionAltFt(), altFt,
        callsign: spokenCallsign(flight, settings.telephony), mhzOf: (pos) => mhzOf(flight, pos),
        placeName: (name) => { const airport = airportName(name); return airport === null ? spokenName(name) : spokenPlace(airport); },
        nameOf: (pos) => spokenPosition({ facilityId: directory.facilityOf(pos), role: directory.roleOf(pos) }, settings.facilities) };
    },
  };
}

module.exports = { createPilots };
