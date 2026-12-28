'use strict';

// The traffic's aircraft on the ground, moved on our word (docs/adr/0221): what each one may do from its strip (ground/word.js), who else is there,
// and its next order (ground/mover.js). It is only possible at a field with a network of taxiways (config/ground/) and while the DCS side
// answers (ground/hook.js) and DCS has the parking places of the file (parking-check.js); without, `isReady` is false and DCS taxis an arrival as it likes.
// An aircraft's `ground` is `{ field, spot, isIn }`: the parking place it comes from or goes to, `isIn` for one that has landed.

const { endsInUse } = require('../flight/world-reads.js');
const { wordFor } = require('../ground/word.js');
const { freeSpot, openSpots } = require('../ground/spots.js');
const { freeSlot } = require('../ground/last-chance.js');
const { haversineM } = require('../geo.js');
const { localM } = require('../flight-runtime/nav.js');
const { objectIdLua } = require('./dcs-parking-lua.js');
const { trackIdOf } = require('./as-track.js');
const { isDown } = require('./phase.js');

const OTHER_NOSE_M = 10;  // of an aircraft whose type we do not know
const ASK_AGAIN_MS = 10_000;
const ARRIVES_NM = 8;     // DCS sends a landing aircraft on a wide circle while another is on its runway
const LINES_UP_M = 300;    // on the runway without taxiing back along it; that is in ARRIVES_NM
const BACK_MS = 9;        // back along the runway and round, 1,100 m in 110 s in DCS (2026-12-27)
const FINAL_NM_PER_S = 0.05; // what comes in meanwhile, at 180 kt
const THERE_M = 4;
const SHORT_M = 12;        // DCS stops a large one so much before the end of its way: a C-17 6 m (2026-12-28)
const IN_PLACE_M = 15;
const STANDS_KT = 1;
const FACING_MS = 60_000;  // two that wait for each other so long do so for ever
const STANDS_MS = 20 * 60_000; // one that has not moved for so long will not: its engines take up to 7 minutes, and DCS itself takes it away after 70
const SAFE_MS = 120_000;   // in the last chance after its landing
const MOVED_M = 5;
const SEEN_NM = 0.5;       // a player so near would see one disappear
const GOES = Object.freeze({ isToTaxi: true, isHeld: false, mayCross: () => true, mayEnter: true, mayTakeOff: true });

/**
 * @param {object} d
 * @param {{ isRight(field): boolean, staticsAt(field), takenAt(field), refuses(field, id), clear() }} d.parking parking-check.js
 * @param {{ of(field) }} d.networks ground/network.js @param {object} d.hook ground/hook.js @param {object} d.mover ground/mover.js
 * @param {object} d.dcs dcs-aircraft.js @param {object} d.runway runway-watch.js @param {object} d.directory @param {(pos) => string} d.whoWorks
 * @param {() => object} d.world the flight store's @param {(dcsType) => { lengthM, spanM }|null} d.sizeOf @param {(dcsType) => boolean} d.isFighter @param {{ now() }} d.wallClock
 * @param {{ refuses(end), refused(): string[], clear() }} d.takeoffEnds landing-ends.js's, for the ends DCS does not take off from
 * @param {(field) => number[]} d.spotsAt the parking places the fleet's aircraft have or go to @param {{ warn }} d.log
 */
function createTaxiing({ networks, parking, hook, mover, dcs, runway, directory, whoWorks, world, sizeOf, spotsAt, isFighter = () => false, takeoffEnds, wallClock, log }) {
  const objectIds = new Map(); // id -> { id: number|null, askedAt }
  const kept = new Map();      // id -> the parking place it is on its way to or in, { field, spot, isIn }
  const facing = new Map();    // id -> since when it and another wait for each other
  const stood = new Map();     // id -> where it stands and since when, { lat, lon, at }
  const slots = new Map();     // id -> where it waits for its runway, { field, end, slot: { id, runwayEnd }|null, since }, null: at the hold line; `since` when it stands there
  let mission = null;          // of the object ids

  function objectIdOf(ac) {
    if (hook.mission() !== mission) { objectIds.clear(); mission = hook.mission(); }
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
    const word = wordFor(facts, { isIn, groundHuman, towerHuman, isFree: (end) => !mover.isTaken(end, ac.id) && runway.isFree(end, own, isIn ? ARRIVES_NM : roomNm(ac.id)), departureEnd: isIn ? null : departureEndOf(field) });
    const isAlone = !groundHuman && !towerHuman;
    return { ...word, spot: isIn ? ac.ground.spot : null, end: isAlone && word.end !== null ? openEnd(word.end) : word.end };
  }

  /** The end of the runway it stands short of as its strip names it, once it stands there and the strip does not say so yet. */
  function toldShort(facts, { why, isAtStop, shortOf }) {
    if (facts?.surface.state !== 'TAXIING' || why !== 'RUNWAY' || !isAtStop) return null;
    return shortOf.find(e => facts.surface.values.holdShort.includes(e)) ?? shortOf[0];
  }

  /** Whether it has stood too long short of where it goes with nobody working the field, who may have a reason, and no player to see it go. */
  function isStanding(ac, isThere) {
    const was = stood.get(ac.id);
    const isWorked = [directory.movementAreaOwner(ac.ground.field), directory.runwayOwner(ac.ground.field)].some(isHuman);
    if (!was || isThere || isWorked || haversineM(was.lat, was.lon, ac.lat, ac.lon) > MOVED_M) { stood.set(ac.id, { lat: ac.lat, lon: ac.lon, at: wallClock.now() }); return false; }
    return wallClock.now() - was.at >= STANDS_MS && !runway.isPlayerWithin(SEEN_NM, ac);
  }

  /** Whether it is the one of two nose to nose that is taken away: nobody at the ground position sends one another way, and no player sees it. */
  function isFacing(ac) {
    const other = mover.facing(ac.id);
    if (other === null || isHuman(directory.movementAreaOwner(ac.ground.field))) { facing.delete(ac.id); return false; }
    if (!facing.has(ac.id)) facing.set(ac.id, wallClock.now());
    const isOtherIn = kept.get(other)?.isIn ?? false;
    const isTheOne = ac.ground.isIn === isOtherIn ? ac.id > other : ac.ground.isIn;
    return isTheOne && wallClock.now() - facing.get(ac.id) >= FACING_MS && !runway.isPlayerWithin(SEEN_NM, ac);
  }

  /** Those that stand on the field and stay there, in its local metres. */
  function standing(net, field, except) {
    const isOnItsWay = (t) => kept.has(t.trackId.replace(/^sim:/, ''));
    return runway.onTheGround(field, except).filter(t => (t.groundSpeedKt ?? 0) < STANDS_KT && !isOnItsWay(t)).map(t => localM(net.origin, t));
  }

  /** Where aircraft and things stand on the field, in its local metres; `except` a track. */
  function standsOn(net, field, except = null) {
    const [parked, things] = [true, false].map(is => parking.staticsAt(field).filter(s => s.isAircraft === is).map(s => ({ ...localM(net.origin, s), spanM: s.spanM })));
    return { things, parked, places: [...runway.onTheGround(field, except).map(t => localM(net.origin, t)), ...parked] };
  }

  /** The parking places one that has landed could have now, its own too. */
  function openTo(ac) {
    const field = ac.ground?.field ?? ac.field;
    if (!isDown(ac.step) || ac.step.name === 'PARKED' || !field || !isReady(field)) return [];
    const { places, things } = standsOn(networks.of(field), field, trackIdOf(ac));
    const kept = [...spotsAt(field), ...parking.takenAt(field)].filter(id => id !== ac.ground?.spot);
    return openSpots(networks.of(field), sizeOf(ac.dcsType), { places, things, kept });
  }

  /** The slot in the last chance a fighter waits in, chosen once as it starts to taxi to that end, or in from the far end of the runway it landed on; null: none. */
  function slotOf(ac, { isToTaxi, end }, from) {
    const { field, isIn } = ac.ground;
    if (!isFighter(ac.dcsType) || (!isIn && end === null)) return null;
    const had = slots.get(ac.id);
    if (had && (isIn || had.end === end)) return had.slot;
    const rowEnd = isIn ? directory.runwayEnds(ac.step.end).find(e => e !== ac.step.end) ?? null : end;
    if (!isToTaxi || rowEnd === null) return null;
    const net = networks.of(field);
    const { places, parked, things } = standsOn(net, field);
    const wide = { spanM: sizeOf(ac.dcsType)?.spanM ?? 0, beside: [...parked, ...things] };
    const own = localM(net.origin, ac);
    const found = freeSlot(net, rowEnd, {
      isIn,
      places: places.filter(p => Math.hypot(p.x - own.x, p.y - own.y) > THERE_M),
      kept: [...slots].filter(([id, s]) => id !== ac.id && s.field === field && s.slot !== null && !mover.isPastSlot(id)).map(([, s]) => s.slot.id),
      isReached: (id) => mover.metersTo(field, from, { ...(isIn ? { spot: ac.ground.spot } : { runwayEnd: end }), slot: { id, runwayEnd: rowEnd } }, standing(net, field, trackIdOf(ac)), wide) !== null,
    });
    const slot = found === null ? null : { id: found, runwayEnd: rowEnd };
    slots.set(ac.id, { field, end, slot, since: null });
    return slot;
  }

  /** Whether one that landed has stood in its slot long enough. */
  function isSafe(ac) {
    const had = slots.get(ac.id);
    if (had?.slot && had.since === null && mover.isInSlot(ac.id, ac.groundKt)) had.since = wallClock.now();
    return !had?.slot || (had.since !== null && wallClock.now() - had.since >= SAFE_MS);
  }

  return {
    isReady,
    departureEndOf,
    /** The runway ends it cannot take off from. */
    refusedEnds: () => takeoffEnds.refused(),
    isTowerHuman: (field) => isHuman(directory.runwayOwner(field)),
    /** A parking place for the type nobody has or goes to, its id, or null; with `from` (an aircraft) one it can get to, without one it can leave for the runway. */
    spotFor(field, dcsType, from = null) {
      const net = networks.of(field);
      const { places, parked, things } = standsOn(net, field);
      const stand = standing(net, field, from && trackIdOf(from));
      const end = from ? null : departureEndOf(field);
      const wide = { spanM: sizeOf(dcsType)?.spanM ?? 0, beside: [...parked, ...things] };
      const metersTo = (spot) => (from ? mover.metersTo(field, from, { spot: spot.id }, stand, wide)
        : end === null ? 0 : mover.metersTo(field, { ...spot, hdg: null }, { runwayEnd: end }, stand, wide));
      return freeSpot(net, sizeOf(dcsType), { places, things, kept: [...spotsAt(field), ...parking.takenAt(field)], metersTo })?.id ?? null;
    },
    /** The names of the parking places it could be told to taxi to. */
    standsFor: (ac) => openTo(ac).map(s => s.name),
    /** The parking place its strip names, its id; null: none, or one it cannot have any more. */
    toldSpot(ac, facts) {
      const name = facts?.surface.values.stand ?? null;
      return name === null ? null : openTo(ac).find(s => s.name === name)?.id ?? null;
    },
    /** Whether DCS put it into another place than the one it was made for: that one is not used again. */
    isElsewhere(ac) {
      if (isInItsPlace(ac)) return false;
      const { field, spot } = ac.ground;
      parking.refuses(field, spot);
      log.warn('DCS put an aircraft into another parking place: it is taken away', { id: ac.id, type: ac.dcsType, field, spot, at: `${ac.lat.toFixed(5)} ${ac.lon.toFixed(5)}` });
      return true;
    },
    /**
     * One look at an aircraft on our taxiways, its order sent. `goes`: it takes off, and nothing holds it any more.
     * @returns {{ isThere: boolean, takesOff: boolean, shortOf: string|null, isStuck: boolean }|null} `isStuck` it is to be taken away; null: it
     *   cannot be moved now
     */
    look(ac, facts, { goes = false } = {}) {
      const { field, spot } = ac.ground;
      kept.set(ac.id, { field, spot, isIn: ac.ground.isIn });
      if (!isReady(field)) return null;
      const objectId = objectIdOf(ac);
      if (objectId === null) return null;
      const others = goes ? [] : runway.onTheGround(field, trackIdOf(ac)).map(t => ({ id: t.trackId.replace(/^sim:/, ''), lat: t.lat, lon: t.lon, noseM: OTHER_NOSE_M }));
      const word = wordOf(ac, facts);
      const place = { id: ac.id, objectId, lat: ac.lat, lon: ac.lon, hdg: isInItsPlace(ac) ? null : ac.hdg, nose: ac.hdg, kt: ac.groundKt, noseM: noseOf(ac) };
      const seen = mover.move(place, field, { ...word, ...(goes ? GOES : {}), slot: slotOf(ac, word, place), isSafe: ac.ground.isIn && isSafe(ac) }, others);
      if (seen.why === 'OTHER_END' && !takeoffEnds.refused().includes(word.end)) {
        takeoffEnds.refuses(word.end);
        log.warn('DCS does not take off from that runway end', { end: word.end });
      }
      const isThere = seen.leftM !== null && (seen.leftM < THERE_M || (seen.leftM < SHORT_M && seen.why === null && ac.groundKt < STANDS_KT));
      const isStuck = [isFacing(ac), isStanding(ac, isThere)].some(Boolean);
      if (isStuck) log.warn('an aircraft that does not get on is taken away', { id: ac.id, type: ac.dcsType, field, spot, at: `${ac.lat.toFixed(5)} ${ac.lon.toFixed(5)}` });
      return { isThere, takesOff: word.mayTakeOff && seen.why === null && seen.isFree, shortOf: toldShort(facts, seen), isStuck };
    },
    /** It flies, or is gone. */
    letGo(id) { mover.letGo(id); for (const known of [objectIds, kept, facing, stood, slots]) known.delete(id); },
    /** Those of the fleet that keep a parking place. */
    keepOnly(ids) { for (const id of [...kept.keys()]) if (!ids.has(id)) this.letGo(id); },
    missionLoaded() { parking.clear(); for (const known of [objectIds, kept, facing, stood, slots]) known.clear(); takeoffEnds.clear(); mover.missionLoaded(); },
  };
}

module.exports = { createTaxiing };
