'use strict';

// Who a contact is, from the flight records (STATE-MODEL-PLAN-S2 Task 13; DES §5.1, §5.9; docs/adr/0059). It replaces
// the callsign source src/surveillance/identity.js reads today (`correlationStore.trackIndex()` CORRELATED entries and
// `flightDataStore.getFlightData(id).identity.callsign`). A track is a flight's when the flight is ACTIVE and its
// record's `bindings.track` names it (S5: bindings are record fields, made by Task 10's world feed or `flight-bind`).
// The identity rule is kept (DES §5.1, ADR 0059): a bound flight's callsign wins over a controller's tag and the track
// number; surveillance/identity.js keeps that order, this only answers the first source.
//   flightOfTrack(trackId)    the bound ACTIVE flight's record (read only), or null
//   callsignOfTrack(trackId)  its callsign, or null
//   trackedFlights()          Map trackId -> flightId of every bound track, the shape the conflict alert's
//                             `trackedFlights` dep has today (alerts/conflict-roles.js, ADR 0118 "tracked")
// Two ACTIVE flights bound to one track name nobody (no first match, Global Constraints; the world feed binds a code
// to one track only, `local`). Track ids are compared as strings (a binding id may be a number, record-io.js).
// The index is rebuilt only when the store hands out a new world: the store replaces the world object on every change
// (flight-store.js apply, bind, reset), so one tick's many reads share one index.

/** @returns {Map<string, object>} trackId -> the one ACTIVE flight bound to it */
function indexWorld(world) {
  const index = new Map();
  const shared = new Set();
  for (const fl of Object.values(world.flights)) {
    const track = fl.bindings?.track;
    if (fl.life?.state !== 'ACTIVE' || track === undefined || track === null) continue;
    const key = String(track);
    if (index.has(key)) shared.add(key);
    else index.set(key, fl);
  }
  for (const key of shared) index.delete(key);
  return index;
}

/**
 * @param {{ world: () => object }} store a FlightStore (Task 9), or anything answering world()
 * @returns {{ flightOfTrack: Function, callsignOfTrack: Function, trackedFlights: Function }}
 */
function identityFeed(store) {
  let seen = null;
  let index = new Map();
  const current = () => {
    const w = store.world();
    if (w !== seen) { seen = w; index = indexWorld(w); }
    return index;
  };
  return {
    flightOfTrack: (trackId) => current().get(String(trackId)) ?? null,
    callsignOfTrack: (trackId) => current().get(String(trackId))?.callsign ?? null,
    trackedFlights: () => new Map([...current()].map(([track, fl]) => [track, fl.id])),
  };
}

module.exports = { identityFeed };
