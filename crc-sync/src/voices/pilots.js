'use strict';

// The simulated pilots (the traffic's, and the recovery tanker's: docs/adr/0225) as the voices see them (docs/adr/0196), read from the strips and tracks when asked, nothing kept:
//   positionOf   the Position a pilot talks to: the one the flight was sent to, else the one that holds it; null on an outside
//                frequency
//   isHeard      a human works there (flight-runtime/who-works.js); a pilot talks to nobody else
//   channelOf    that Position's frequency for the pilot: civil and military each on the band of the settings, with one band only
//                on that one; null when the SOT has none for it
//   unableAt     the fixes the flight cannot cross as told: not on its way, or not in time at the rates it flies (4-5-7; P/CG
//                UNABLE). On a heading it cannot know yet, and takes the restriction
//   limited      the speed or altitude it cannot fly as told, as its aircraft found (traffic/limits.js)
//   inbound      what the pilot of an arrival says of itself (inbound.js)
//   outbound     what the pilot of a departure wants next on the ground (outbound.js)
//   wordsFor     what phrases.js wants to know about the flight, `altFt` the altitude the pilot speaks of

const { tankerOfFlight } = require('../flight/ship/tankers.js');
const { clearedPath } = require('../flight/cleared-path.js');
const { isReachable, nmAlong } = require('../flight/crossings.js');
const { RATES } = require('../traffic/fly.js');
const { bandOf } = require('../radio/bands');
const { haversineM } = require('../geo.js');
const { spokenCallsign, spokenName, spokenPlace, spokenPosition } = require('./words.js');

const M_PER_NM = 1852;

/**
 * @param {object} d
 * @param {{ world() }} d.store @param {Function} d.lookupsFor @param {{ facilityOf, roleOf, runwayOwner, tankerOf }} d.directory the flight runtime's
 * @param {(pos) => string} d.whoWorks
 * @param {(facilityId) => Record<string, { mhz: number }[]>} d.positionFrequencies frequencies/service-frequencies.js
 * @param {() => number|null} d.transitionAltFt
 * @param {(icao: string) => string|null} d.airportName the name of an airport's code, null for any other word
 * @param {(name: string) => { lat, lon }|null} d.pointOf
 * @param {object} d.inbound inbound.js @param {object} d.outbound outbound.js @param {object} d.settings settings.js
 */
function createPilots({ store, lookupsFor, directory, whoWorks, positionFrequencies, transitionAltFt, airportName, pointOf, inbound, outbound, settings }) {
  const trackOf = (id) => lookupsFor(store.world()).aircraft(id);
  const isOurTanker = (id) => { const its = tankerOfFlight(store.world(), id); return its !== null && directory.tankerOf(its.ship)?.orders === true; };
  const isPilot = (f) => f?.life.state === 'ACTIVE' && (trackOf(f.id)?.simulated === true || isOurTanker(f.id));
  const voiceOf = (flight) => (flight.aircraft.military ? settings.military : settings.civil);

  function mhzOf(flight, pos) {
    const rows = (positionFrequencies(directory.facilityOf(pos))[pos] ?? []).filter(r => bandOf(r.mhz) !== null);
    return (rows.find(r => bandOf(r.mhz) === voiceOf(flight).band) ?? rows[0])?.mhz ?? null;
  }

  function altFtOf(flight) {
    const track = trackOf(flight.id);
    return track?.modeCFt ?? track?.altFt ?? null;
  }

  /** The fix the aircraft holds at or is about to, as told or at its clearance limit; null with none. */
  function heldFix({ id, facts }) {
    const track = trackOf(id);
    return clearedPath(facts, track?.flown ?? null, pointOf, null, !!track?.landsAt).hold?.fix ?? null;
  }

  function nmTo({ id }, fix) {
    const [track, place] = [trackOf(id), pointOf(fix)];
    return track && place ? haversineM(track.lat, track.lon, place.lat, place.lon) / M_PER_NM : null;
  }

  function unableAt({ id, facts }, altFt) {
    const track = trackOf(id);
    const given = facts.vertical.values.crossings;
    if (!track || altFt === null || !given.length || facts.lateral.state === 'VECTORED') return [];
    const { fixes, crossings } = clearedPath(facts, track.flown, pointOf, track, !!track.landsAt);
    const canMake = (c) => isReachable(altFt, c, nmAlong(track, fixes, c.fix, pointOf) ?? 0, track.groundSpeedKt, RATES);
    return given.map(c => c.fix).filter(fix => !crossings.some(c => c.fix === fix && canMake(c)));
  }

  /** The limits its pilot is unable to go beyond, of the speed and the altitude the strip has now; null where it can. */
  function limitedNow({ id, facts }) {
    const { speed, altitude } = trackOf(id)?.limited ?? {};
    const refuses = (it, fact, kept) => (it && it.version === fact.version && it[kept] !== null ? it : null);
    return { speed: refuses(speed, facts.speed, 'keepKt'), altitude: refuses(altitude, facts.vertical, 'keepFt') };
  }

  /** Whether it leaves a field of the Position's Facility: still on the ground, or up from there and no arrival. */
  function isDeparting({ facts: { surface: { state, values } } }, pos, { leaving, arriving }) {
    if (leaving) return true;
    const field = state === 'AIRBORNE' && !arriving ? values.departedFrom : null;
    return Boolean(field) && directory.facilityOf(directory.runwayOwner(field)) === directory.facilityOf(pos);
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
    altFtOf,
    unableAt,
    heldFix,
    inbound,
    outbound,
    /** How far the aircraft is from the fix, null when that is not known. */
    nmTo,
    /** @param {{ altFt: number|null, unable: string[], inbound: object|null }} seen what the pilot last saw: altFtOf, unableAt, inbound.of */
    wordsFor(flight, { altFt, unable, inbound: arriving, landed = null, outbound: leaving = null }) {
      return { transitionAltFt: transitionAltFt(), altFt, unable, inbound: arriving, landed, outbound: leaving, limited: limitedNow(flight), roleOf: directory.roleOf,
        callsign: spokenCallsign(flight, settings.telephony), mhzOf: (pos) => mhzOf(flight, pos),
        placeName: (name) => { const airport = airportName(name); return airport === null ? spokenName(name) : spokenPlace(airport); },
        beacon: flight.beacon ?? null,
        nameOf: (pos) => spokenPosition({ facilityId: directory.facilityOf(pos), role: directory.roleOf(pos), isDeparting: isDeparting(flight, pos, { leaving, arriving }) }, settings.facilities) };
    },
  };
}

module.exports = { createPilots };
