'use strict';

// The traffic's aircraft on the ground, moved on our word (docs/adr/0221): what each one may do from its strip (ground/word.js), who else is there,
// and its next order (ground/mover.js). It is only possible at a field with a network of taxiways (config/ground/) and while the DCS side
// answers (ground/hook.js) and DCS has the parking places of the file (parking-check.js); without, `isReady` is false and DCS taxis an arrival as it likes.
// An aircraft's `ground` is `{ field, spot, isIn }`: the parking place it comes from or goes to, `isIn` for one that has landed.

const { endsInUse } = require('../flight/world-reads.js');
const { wordFor } = require('../ground/word.js');
const { freeSpot } = require('../ground/spots.js');
const { haversineM } = require('../geo.js');
const { localM } = require('../flight-runtime/nav.js');
const { objectIdLua } = require('./dcs-parking-lua.js');
const { trackIdOf } = require('./as-track.js');

const OTHER_NOSE_M = 10;  // of an aircraft whose type we do not know
const ASK_AGAIN_MS = 10_000;
const ARRIVES_NM = 8;     // DCS sends a landing aircraft on a wide circle while another is on its runway
const LINES_UP_M = 300;    // on the runway without taxiing back along it; that is in ARRIVES_NM
const BACK_MS = 9;        // back along the runway and round, 1,100 m in 110 s in DCS (2026-12-27)
const FINAL_NM_PER_S = 0.05; // what comes in meanwhile, at 180 kt
const THERE_M = 4;
const IN_PLACE_M = 15;
const GOES = Object.freeze({ isToTaxi: true, isHeld: false, mayCross: () => true, mayEnter: true, mayTakeOff: true });

/**
 * @param {object} d
 * @param {{ isRight(field): boolean, clear() }} d.parking parking-check.js
 * @param {{ of(field) }} d.networks ground/network.js @param {object} d.hook ground/hook.js @param {object} d.mover ground/mover.js
 * @param {object} d.dcs dcs-aircraft.js @param {object} d.runway runway-watch.js @param {object} d.directory @param {(pos) => string} d.whoWorks
 * @param {() => object} d.world the flight store's @param {(dcsType) => { lengthM, spanM }|null} d.sizeOf @param {{ now() }} d.wallClock
 * @param {{ refuses(end), refused(): string[], clear() }} d.takeoffEnds landing-ends.js's, for the ends DCS does not take off from
 * @param {{ warn }} d.log
 */
function createTaxiing({ networks, parking, hook, mover, dcs, runway, directory, whoWorks, world, sizeOf, takeoffEnds, wallClock, log }) {
  const objectIds = new Map(); // id -> { id: number|null, askedAt }
  const kept = new Map();      // id -> the parking place it is on its way to or in, { field, spot }

  function objectIdOf(ac) {
    const known = objectIds.get(ac.id) ?? { id: null, askedAt: -Infinity };
    if (known.id === null && wallClock.now() - known.askedAt >= ASK_AGAIN_MS) {
      const asked = { id: null, askedAt: wallClock.now() };
      if (dcs.order(ac.id, 'id', (name) => objectIdLua({ name }), (ok, answer) => { if (ok && Number.isInteger(answer.id)) asked.id = answer.id; })) objectIds.set(ac.id, asked);
    }
    return known.id;
  }

  const isHuman = (pos) => pos !== null && whoWorks(pos) === 'HUMAN';
  /** `end`, or the other end of its runway where DCS does not take off from it. */
  const openEnd = (end) => (takeoffEnds.refused().includes(end) ? directory.runwayEnds(end).find(e => e !== end) ?? null : end);
  /** The one end departures use and DCS takes off from, or null. With nobody at the tower the pilot takes the other end where DCS wants it (AIM 4-1-9). */
  function departureEndOf(field) {
    const ends = endsInUse(world(), directory.endsOfField(field)).filter(e => e.use !== 'ARRIVALS');
    if (ends.length !== 1) return null;
    const open = openEnd(ends[0].end);
    return open === ends[0].end || !isHuman(directory.runwayOwner(field)) ? open : null;
  }
  const isReady = (field) => networks.of(field) !== null && hook.isUp() && parking.isRight(field);
  const noseOf = (ac) => (sizeOf(ac.dcsType)?.lengthM ?? 2 * OTHER_NOSE_M) / 2;

  /** From its parking place it leaves either way. */
  function isInItsPlace({ ground, lat, lon }) {
    const spot = ground.isIn ? null : networks.of(ground.field).spots.find(s => s.id === ground.spot);
    return Boolean(spot) && haversineM(lat, lon, spot.lat, spot.lon) < IN_PLACE_M;
  }

  /** How far out the next landing aircraft must be for it to go onto the runway: more when it taxis back along it first. */
  const roomNm = (id) => ARRIVES_NM + Math.max(0, mover.onRunwayM(id) - LINES_UP_M) / BACK_MS * FINAL_NM_PER_S;

  function wordOf(ac, facts) {
    const { field, isIn } = ac.ground;
    const own = trackIdOf(ac);
    const groundHuman = isHuman(directory.movementAreaOwner(field));
    const towerHuman = isHuman(directory.runwayOwner(field));
    const word = wordFor(facts, { isIn, groundHuman, towerHuman, isFree: (end) => runway.isFree(end, own, isIn ? ARRIVES_NM : roomNm(ac.id)), departureEnd: isIn ? null : departureEndOf(field) });
    const isAlone = !groundHuman && !towerHuman;
    return { ...word, spot: isIn ? ac.ground.spot : null, end: isAlone && word.end !== null ? openEnd(word.end) : word.end };
  }

  /** The end of the runway it stands short of as its strip names it, once it stands there and the strip does not say so yet. */
  function toldShort(facts, { why, isAtStop, shortOf }) {
    if (facts?.surface.state !== 'TAXIING' || why !== 'RUNWAY' || !isAtStop) return null;
    return shortOf.find(e => facts.surface.values.holdShort.includes(e)) ?? shortOf[0];
  }

  return {
    isReady,
    departureEndOf,
    /** The runway ends it cannot take off from. */
    refusedEnds: () => takeoffEnds.refused(),
    isTowerHuman: (field) => isHuman(directory.runwayOwner(field)),
    /** A parking place for the type nobody has or goes to, its id, or null; with `from` one there is a way to. */
    spotFor(field, dcsType, from = null) {
      const net = networks.of(field);
      const places = runway.onTheGround(field, null).map(t => localM(net.origin, t));
      const own = [...kept.values()].filter(k => k.field === field).map(k => k.spot);
      return freeSpot(net, sizeOf(dcsType), { places, kept: own, metersTo: from ? (spot) => mover.metersTo(field, from, spot.id) : undefined })?.id ?? null;
    },
    /**
     * One look at an aircraft on our taxiways, its order sent. `goes`: it takes off, and nothing holds it any more.
     * @returns {{ isThere: boolean, takesOff: boolean, shortOf: string|null }|null} null: it cannot be moved now
     */
    look(ac, facts, { goes = false } = {}) {
      const { field, spot } = ac.ground;
      kept.set(ac.id, { field, spot });
      if (!isReady(field)) return null;
      const objectId = objectIdOf(ac);
      if (objectId === null) return null;
      const others = goes ? [] : runway.onTheGround(field, trackIdOf(ac)).map(t => ({ id: t.trackId.replace(/^sim:/, ''), lat: t.lat, lon: t.lon, noseM: OTHER_NOSE_M }));
      const word = wordOf(ac, facts);
      const place = { id: ac.id, objectId, lat: ac.lat, lon: ac.lon, hdg: isInItsPlace(ac) ? null : ac.hdg, kt: ac.groundKt, noseM: noseOf(ac) };
      const seen = mover.move(place, field, goes ? { ...word, ...GOES } : word, others);
      if (seen.why === 'OTHER_END' && !takeoffEnds.refused().includes(word.end)) {
        takeoffEnds.refuses(word.end);
        log.warn('DCS does not take off from that runway end', { end: word.end });
      }
      return { isThere: seen.leftM !== null && seen.leftM < THERE_M, takesOff: word.mayTakeOff && seen.why === null && seen.isFree, shortOf: toldShort(facts, seen) };
    },
    /** It flies, or is gone. */
    letGo(id) { mover.letGo(id); objectIds.delete(id); kept.delete(id); },
    /** Those of the fleet that keep a parking place. */
    keepOnly(ids) { for (const id of [...kept.keys()]) if (!ids.has(id)) this.letGo(id); },
    missionLoaded() { parking.clear(); objectIds.clear(); kept.clear(); takeoffEnds.clear(); mover.missionLoaded(); },
  };
}

module.exports = { createTaxiing };
