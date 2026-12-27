'use strict';

// The traffic's aircraft (docs/superpowers/specs/2026-12-22-center-overflights-design.md §5). Once a second each one flies on
// as its strip says (fly.js), or is where DCS has it (dcs-pilot.js says which), and its one target goes into the track store
// beside DCS's; the world feed then binds the two by the beacon code, as for any aircraft. The strips are read, never written:
// there is nothing here a strip does not say, only where the aircraft is and what it has flown over (`flown`, cleared-path.js;
// its track shows it). One for a field lands (arrival.js): only that its pilot goes around unasked is said to its strip, by the world.
//   - it squawks the code its clearance gave (store/codes.js boundCode)
//   - past the outer edge (edge.js) the strip ends LEFT_AREA, whoever holds the flight, and the aircraft with it, after EDGE_S
//     outside: two outlines need not meet exactly. A new aircraft starts outside and has WAIT_S to come in
//   - a strip that ended, however, takes its aircraft with it on the next tick; one that has landed taxis in and stands a while,
//     and a strip still there when it is taken away ends then
//   - time is the mission's: what passed since the last tick, STEP_S at most (a clock set, a pause) and never back
//   - with no mission or no airspace known (a start, a mission load) they stand still and give no target
//   - one that is lost in DCS has no target any more; its strip stays for its controller, and nobody flies it again.
//     `lostS`, for how long, is the one place that says so: null until dcs-pilot.js is certain, and the wiring lets others read it
//   - kept in state/traffic-flights.json (fleet-file.js), written on every coming and going, every SAVE_TICKS and at stop; the
//     store's mission reset clears it, a DCS mission load does not

const { boundCode } = require('../flight-runtime/store/codes.js');
const { createWorldApplier } = require('../flight-runtime/world-inputs.js');
const { assignedAltFt } = require('../flight/cleared-path.js');
const { FLYING, isDcsOwn, isDown, isOut } = require('./phase.js');
const { follow } = require('./fly.js');
const { asTrack, trackIdOf } = require('./as-track.js');

const STEP_S = 5;
const WAIT_S = 5 * 60;
const EDGE_S = 30;
const SAVE_TICKS = 5;

/**
 * @param {object} d
 * @param {{ world(), apply(input), onReset(fn) }} d.store the flight store
 * @param {{ update(unit), remove(id) }} d.trackStore src/tracks.js
 * @param {{ read(), write(aircraft) }} d.file fleet-file.js
 * @param {{ now(): number }} d.clock the mission clock
 * @param {{ ready(): boolean, pointOf(name), magVarAt(lat, lon), convergenceAt(lat, lon), windOver(levelFt), altMFor(levelFt),
 *   insideCenters(point): boolean }} d.geometry `ready` whether the loaded mission's points and airspace are known
 * @param {{ fly(ac, facts), tick(ids) }|null} [d.dcs] dcs-pilot.js, null: crc-sync flies them all
 * @param {{ look(was, ac, facts, q), refusedEnds() }|null} [d.arrival] arrival.js, null: nobody lands
 * @param {{ look(ac, facts, q) }|null} [d.departure] departure.js, null: nobody takes off @param {object|null} [d.taxiing] taxiing.js
 * @param {{ warn }} d.log
 * @returns {{ add(aircraft): void, tick(): void, atField(field): { onTheWay: number, down: number }, lostS(flightId): number|null, stop(): void }}
 */
function createFleet({ store, trackStore, file, clock, geometry, dcs = null, arrival = null, departure = null, taxiing = null, log }) {
  const aircraft = new Map(file.read().map(ac => [ac.id, ac]));
  const toStrips = createWorldApplier({ apply: (input) => store.apply(input), log, what: 'traffic' });
  let last = null;
  let ticks = 0;

  const save = () => file.write([...aircraft.values()]);
  const flightOf = (ac) => {
    const flight = store.world().flights[ac.flightId];
    return flight?.life.state === 'ACTIVE' ? flight : null;
  };

  /** Whether its strip still flies it, or it has landed and needs none. */
  const isKept = (ac) => flightOf(ac) !== null || isDown(ac.step);

  function drop(ac) {
    aircraft.delete(ac.id);
    trackStore.remove(trackIdOf(ac));
  }

  /** `ac` flown on by crc-sync for `seconds`, in steps of STEP_S. */
  function flyOn(ac, facts, seconds) {
    let at = ac;
    for (let left = seconds; left > 0; left -= STEP_S) at = follow(at, facts, geometry, Math.min(STEP_S, left));
    return at;
  }

  /** Whether another than `id` is on its landing at the field. */
  const isLanding = (field, id) => [...aircraft.values()].some(ac => ac.id !== id && ac.field === field && ac.step.name === 'RELEASED');

  /** One DCS has no more, or does not report: `lost`, arrived when it had landed, or crc-sync's again in another mission. */
  function unreported(ac, flight, { lost: isLost, isGone }) {
    const answer = (o) => ({ ac, isThere: false, left: false, missed: false, isOver: false, shortOf: null, ...o });
    const lost = isLost || (isGone && isOut(ac.step)); // it has nowhere to go on from
    if (isDown(ac.step)) return answer({ isOver: lost || isGone });
    if (isGone) return answer({ ac: { ...ac, step: FLYING } });
    if (lost) log.warn('a traffic flight was lost in DCS', { callsign: flight.callsign });
    return answer({ ac: { ...ac, lostS: lost ? 0 : null } });
  }

  /** The aircraft after `dtS`: where it is, whether it has a target, is past the outer edge, goes around unasked or is taken away. */
  function moved(ac, flight, dtS) {
    if (ac.lostS !== null) return { ac: { ...ac, lostS: ac.lostS + dtS }, isThere: false, left: false, missed: false, isOver: false, shortOf: null };
    const facts = flight?.facts ?? null;
    const { by, ac: at, missedS, lost, isGone } = dcs?.fly(ac, facts) ?? { by: 'CRC', ac, missedS: null };
    if (by === 'NOBODY') return unreported(ac, flight, { lost, isGone });
    const there = by === 'DCS' ? at : flyOn(at, facts, missedS ?? dtS);
    const q = { isInDcs: by === 'DCS', isFieldTaken: isLanding(ac.field, ac.id), dtS };
    const { ac: next, missed, isOver, shortOf = null } = (isOut(ac.step) ? departure?.look(there, facts, q) : arrival?.look(ac, there, facts, q)) ?? { ac: there, missed: false, isOver: false };
    if (isDcsOwn(next.step)) return { ac: { ...next, outsideS: 0 }, isThere: true, left: false, missed, isOver, shortOf };
    // One that falls out of the sky in DCS falls below the airspace, not out of it
    const altFt = Math.max(next.levelFt, assignedAltFt(facts) ?? 0);
    const inside = geometry.insideCenters({ lat: next.lat, lon: next.lon, altFt });
    const entered = ac.entered || inside;
    const outsideS = inside ? 0 : ac.outsideS + dtS;
    return { ac: { ...next, entered, outsideS }, isThere: true, left: outsideS > (entered ? EDGE_S : WAIT_S), missed, isOver, shortOf };
  }

  function show(ac, flight) {
    const said = flight ? { callsign: flight.callsign, type: flight.aircraft.type, code: boundCode(flight) } : { callsign: ac.id, type: ac.dcsType, code: null };
    trackStore.update(asTrack(ac, { ...said, taxisAt: ac.ground && ac.step.name !== 'PARKED' && taxiing?.isReady(ac.ground.field) ? ac.ground.field : null, taxisTo: ac.ground?.isIn ? ac.ground.spot : null, openStands: taxiing?.standsFor(ac) ?? [], refusedEnds: (isOut(ac.step) ? taxiing?.refusedEnds() : arrival?.refusedEnds()) ?? [],
      convergenceAt: geometry.convergenceAt, altMFor: geometry.altMFor }));
  }

  /** The strip ends with its aircraft, whoever holds it. */
  const leftArea = ({ id }) => ({ subjectId: id, source: 'world', end: { subjectId: id, reason: 'LEFT_AREA' } });

  function flyAll(dtS) {
    const inputs = [];
    const there = new Set([...aircraft.values()].filter(ac => ac.lostS === null && isKept(ac)).map(ac => ac.id));
    dcs?.tick(there);
    taxiing?.keepOnly(there);
    for (const ac of [...aircraft.values()]) {
      const flight = flightOf(ac);
      if (!isKept(ac)) { drop(ac); continue; }
      if (!dcs && isDcsOwn(ac.step)) { // DCS was switched off meanwhile: crc-sync flies nobody on from the ground or a landing
        drop(ac);
        if (flight) inputs.push(leftArea(flight));
        continue;
      }
      const now = moved(ac, flight, dtS);
      if (now.isOver) {
        drop(ac);
        if (flight) inputs.push(leftArea(flight));
        continue;
      }
      aircraft.set(ac.id, now.ac);
      if (now.isThere) show(now.ac, flight); else trackStore.remove(trackIdOf(ac));
      if (now.missed) inputs.push({ subjectId: flight.id, source: 'world', fact: 'lateral', kind: 'missed', args: {} });
      if (now.shortOf) inputs.push({ subjectId: flight.id, source: 'world', fact: 'surface', kind: 'holdShort', args: { runwayEnd: now.shortOf } });
      if (now.left) inputs.push(leftArea(flight));
    }
    toStrips.run(inputs);
    for (const ac of [...aircraft.values()]) if (!isKept(ac)) drop(ac);
  }

  function tick() {
    const now = clock.now();
    const dtS = last === null ? 0 : Math.min(STEP_S, Math.max(0, (now - last) / 1000));
    last = now;
    if (aircraft.size === 0 && !dcs) return;
    const before = aircraft.size;
    if (geometry.ready()) flyAll(dtS);
    ticks += 1;
    if (aircraft.size !== before || ticks % SAVE_TICKS === 0) save();
  }

  store.onReset(() => {
    for (const ac of [...aircraft.values()]) drop(ac);
    save();
  });

  return {
    /**
     * @param {object} ac its strip made already: fly.js's `{ id, flightId, cruiseKt, lat, lon, levelFt, hdg, kt }` and what DCS is to
     *   show, `{ dcsType, paint, fuelKg }` (settings.js); one that is to take off with `step` COLD and its `ground` (taxiing.js)
     */
    add(ac) {
      aircraft.set(ac.id, { field: null, ground: null, step: FLYING, ...ac, stillS: 0, course: ac.hdg, groundKt: ac.kt, flown: null, entered: false, outsideS: 0, lostS: null });
      save();
    },
    tick,
    /** How many are made to land at the field: on their way, and landed and still there. */
    atField(field) {
      const all = [...aircraft.values()].filter(ac => ac.field === field && ac.lostS === null);
      const down = all.filter(ac => isDown(ac.step)).length;
      return { onTheWay: all.length - down, down };
    },
    /** How many of the field's are still to fly. */
    outAt: (field) => [...aircraft.values()].filter(ac => isOut(ac.step) && ac.ground.field === field && ac.lostS === null).length,
    /** The parking places its aircraft have or go to at the field, from the moment one is made for it: DCS shows it only seconds later. */
    spotsAt: (field) => [...aircraft.values()].filter(ac => ac.ground?.field === field).map(ac => ac.ground.spot),
    has: (flightId) => [...aircraft.values()].some(ac => ac.flightId === flightId),
    /** @returns {number|null} the seconds since the flight's aircraft was lost in DCS; null: it is not, or is none of the fleet's */
    lostS: (flightId) => [...aircraft.values()].find(ac => ac.flightId === flightId)?.lostS ?? null,
    stop: save,
  };
}

module.exports = { createFleet };
