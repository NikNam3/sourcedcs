'use strict';

// The traffic's aircraft (docs/superpowers/specs/2026-12-22-center-overflights-design.md §5). Once a second each one flies on
// as its strip says (flight/cleared-path.js, fly.js) and its target goes into the track store beside DCS's; the world feed
// then binds the two by the beacon code, as for any aircraft. The strips are read, never written: there is nothing here a
// strip does not say, only where the aircraft is.
//   - it squawks the code its clearance gave (store/codes.js boundCode)
//   - past the outer edge (edge.js) the strip ends LEFT_AREA, whoever holds the flight, and the aircraft with it, after EDGE_S
//     outside: two outlines need not meet exactly. A new aircraft starts outside and has WAIT_S to come in
//   - a strip that ended, however, takes its aircraft with it on the next tick
//   - time is the mission's: what passed since the last tick, STEP_S at most (a clock set, a pause) and never back
//   - with no mission or no airspace known (a start, a mission load) they stand still and give no target
//   - kept in state/traffic-flights.json (fleet-file.js), written on every coming and going, every SAVE_TICKS and at stop; the
//     store's mission reset clears it, a DCS mission load does not

const { clearedPath } = require('../flight/cleared-path.js');
const { boundCode } = require('../flight-runtime/store/codes.js');
const { createWorldApplier } = require('../flight-runtime/world-inputs.js');
const { step } = require('./fly.js');
const { asTrack, altMFor, trackIdOf } = require('./as-track.js');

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
 * @param {{ ready(): boolean, pointOf(name), magVarAt(lat, lon), convergenceAt(lat, lon), pressureAltFt(altM),
 *   insideCenters(point): boolean }} d.geometry `ready` whether the loaded mission's points and airspace are known
 * @param {{ warn }} d.log
 * @returns {{ add(aircraft): void, tick(): void, stop(): void }}
 */
function createFleet({ store, trackStore, file, clock, geometry, log }) {
  const aircraft = new Map(file.read().map(ac => [ac.id, ac]));
  const leaving = createWorldApplier({ apply: (input) => store.apply(input), log, what: 'traffic' });
  let last = null;
  let ticks = 0;

  const save = () => file.write([...aircraft.values()]);
  const flightOf = (ac) => {
    const flight = store.world().flights[ac.flightId];
    return flight?.life.state === 'ACTIVE' ? flight : null;
  };

  function drop(ac) {
    aircraft.delete(ac.id);
    trackStore.remove(trackIdOf(ac));
  }

  /** The aircraft after `dtS`, and whether it is past the outer edge. */
  function flown(ac, flight, dtS) {
    const next = step(ac, clearedPath(flight.facts, ac, geometry.pointOf), geometry, dtS);
    const inside = geometry.insideCenters({ lat: next.lat, lon: next.lon, altFt: next.levelFt });
    const entered = ac.entered || inside;
    const outsideS = inside ? 0 : ac.outsideS + dtS;
    return { ac: { ...next, entered, outsideS }, left: outsideS > (entered ? EDGE_S : WAIT_S) };
  }

  function show(ac, flight) {
    trackStore.update(asTrack(ac, { callsign: flight.callsign, type: flight.aircraft.type, code: boundCode(flight),
      convergenceAt: geometry.convergenceAt, altMFor: (levelFt) => altMFor(levelFt, geometry.pressureAltFt) }));
  }

  function flyOn(dtS) {
    const ends = [];
    for (const ac of [...aircraft.values()]) {
      const flight = flightOf(ac);
      if (!flight) { drop(ac); continue; }
      const now = flown(ac, flight, dtS);
      aircraft.set(ac.id, now.ac);
      show(now.ac, flight);
      if (now.left) ends.push({ subjectId: flight.id, source: 'world', end: { subjectId: flight.id, reason: 'LEFT_AREA' } });
    }
    leaving.run(ends);
    for (const ac of [...aircraft.values()]) if (!flightOf(ac)) drop(ac);
  }

  function tick() {
    const now = clock.now();
    const dtS = last === null ? 0 : Math.min(STEP_S, Math.max(0, (now - last) / 1000));
    last = now;
    if (aircraft.size === 0) return;
    const before = aircraft.size;
    if (geometry.ready()) flyOn(dtS);
    ticks += 1;
    if (aircraft.size !== before || ticks % SAVE_TICKS === 0) save();
  }

  store.onReset(() => {
    for (const ac of [...aircraft.values()]) drop(ac);
    save();
  });

  return {
    /** @param {{ id, flightId, cruiseKt, lat, lon, levelFt, hdg, kt }} ac fly.js's Aircraft, its strip made already */
    add(ac) {
      aircraft.set(ac.id, { ...ac, entered: false, outsideS: 0 });
      save();
    },
    tick,
    stop: save,
  };
}

module.exports = { createFleet };
