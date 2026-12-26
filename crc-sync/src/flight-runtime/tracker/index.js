'use strict';

// The tracks of the strips (docs/adr/0213): for each bound flight where its last return was, and what becomes of it without
// one. bindings.js says which aircraft a strip may be bound to and writes the binding; this says whether the radars still have
// it, which return is the next one, and where it is taken to be meanwhile. A track is no part of the flight record: it is made
// again from the returns after a restart.
//   begin(world)          a new pass
//   returnsOf(flight)     what the radars asked for this flight have now, null when none is asked (whose-radars.js)
//   isThere(flight, id)   the radars have that contact now
//   follows(flight, id)   the contact is the track's without looking further: nothing newer came, or it squawks the flight's code
//   saw(flight, id, ...)  a return: the track is there
//   wait(flight, id)      no return counted (the picture is filling)
//   search(flights, ..)   the next return of each (correlate.js)
//   age(flight)           TRACKED, CST, LIST or OVER (coast.js); it is kept, and forgotten when OVER
//   viewOf(id)            the coasting track as the machines read it, null unless it is CST
//   coastOf(id)           `{ state, at, contact }` for the wire, null unless it is CST or LIST
//   coasting()            the CST tracks for the scopes (surveillance/coast-contact.js)

const { predicted } = require('./predict.js');
const { correlate } = require('./correlate.js');
const { stateAt } = require('./coast.js');

const contactIdOf = (flightId) => `cst:${flightId}`;

/**
 * @param {{ radar: { now(), of(facilityIds) }, whoseRadars: (world, flight) => string[], trackView: { viewAt(track) },
 *   settings: object }} deps
 */
function createTracker({ radar, whoseRadars, trackView, settings }) {
  const tracks = new Map(); // flight id -> { state, at, place, code, raw, target, byHand, radarIds, callsign, type }
  let returns = new Map();  // Facility ids, joined -> what their radars have, this pass
  let asked = new Map();    // flight id -> the same, this pass
  let facilities = new Set();
  let now = radar.now();

  function begin(world, flights) {
    now = radar.now();
    returns = new Map();
    asked = new Map();
    facilities = new Set();
    for (const flight of flights) {
      const ids = whoseRadars(world, flight);
      for (const id of ids) facilities.add(id);
      const key = [...ids].sort().join();
      if (!returns.has(key)) returns.set(key, ids.length ? radar.of(ids) : null);
      asked.set(flight.id, returns.get(key));
    }
    for (const id of [...tracks.keys()]) if (!asked.has(id)) tracks.delete(id);
  }

  const returnsOf = (flight) => asked.get(flight.id) ?? null;
  const isRecent = (contact) => contact !== undefined && now - contact.at <= settings.recentSweeps * contact.sweepMs;
  const isThere = (flight, id) => isRecent(returnsOf(flight).contacts.get(id));

  function saw(flight, id, { track, view, byHand }) {
    const contact = returnsOf(flight)?.contacts.get(id);
    tracks.set(flight.id, { state: 'TRACKED', at: contact?.at ?? now, target: id, byHand, code: view?.code ?? null, raw: { ...track },
      place: view && Number.isFinite(view.lat) && Number.isFinite(view.lon)
        ? { lat: view.lat, lon: view.lon, courseDeg: view.courseDeg, groundSpeedKt: view.groundSpeedKt, at: now } : null });
  }

  function follows(flight, id, hasOwnCode) {
    if (!isThere(flight, id)) return false;
    const kept = tracks.get(flight.id);
    return !kept || kept.target !== id || hasOwnCode || returnsOf(flight).contacts.get(id).at <= kept.at;
  }
  const isNewer = (flight, id) => {
    const kept = tracks.get(flight.id);
    return !kept || kept.target !== id || returnsOf(flight).contacts.get(id).at > kept.at;
  };

  function wait(flight, id, byHand) {
    const kept = tracks.get(flight.id);
    if (kept) kept.at = now;
    else tracks.set(flight.id, { state: 'TRACKED', at: now, target: id, byHand, code: null, raw: null, place: null });
  }

  const placeNow = (kept) => kept.place && predicted(kept.place, now - kept.place.at);

  /** @param {(id) => { lat, lon, code, category }|null} contactOf @param {(code) => string|null} heldBy the flight whose code it is */
  function search(flights, taken, contactOf, heldBy) {
    const looking = flights.map((flight) => {
      const kept = tracks.get(flight.id);
      const contacts = [...returnsOf(flight).contacts].filter(([, c]) => isRecent(c)).flatMap(([id, c]) => {
        const seen = contactOf(id);
        if (!seen) return [];
        const code = c.ssr ? seen.code : null;
        return [{ id, lat: seen.lat, lon: seen.lon, code, heldBy: heldBy(code) }];
      });
      return { id: flight.id, place: placeNow(kept), ageMs: now - (kept.place?.at ?? kept.at), code: kept.code, target: kept.target, contacts };
    });
    return correlate(looking, taken, settings);
  }

  function age(flight) {
    const kept = tracks.get(flight.id);
    if (!kept) return null;
    const asks = returnsOf(flight);
    if (asks) Object.assign(kept, { sweepMs: asks.sweepMs, radarIds: asks.radarIds });
    kept.state = stateAt(now - kept.at, kept.sweepMs ?? 0, settings);
    Object.assign(kept, { callsign: flight.callsign, type: flight.aircraft?.type ?? null });
    if (kept.state === 'OVER') tracks.delete(flight.id);
    return kept.state;
  }

  function viewOf(id) {
    const kept = tracks.get(id);
    if (kept?.state !== 'CST' || !kept.place) return null;
    const view = trackView.viewAt({ ...kept.raw, ...placeNow(kept) });
    return { ...view, coasting: true, code: null, modeCFt: null, onRunway: () => null };
  }

  function coastOf(id) {
    const kept = tracks.get(id);
    if (kept?.state !== 'CST' && kept?.state !== 'LIST') return null;
    return { state: kept.state, at: kept.at, contact: kept.state === 'CST' ? contactIdOf(id) : null };
  }

  function coasting() {
    return [...tracks].filter(([, t]) => t.state === 'CST' && t.place).map(([id, t]) => ({ id: contactIdOf(id), at: now, ...placeNow(t),
      target: t.target, radarIds: t.radarIds ?? new Set(), callsign: t.callsign, type: t.type }));
  }

  return {
    begin, returnsOf, isThere, follows, isNewer, saw, wait, search, age, viewOf, coastOf, coasting,
    has: (id) => tracks.has(id),
    stateOf: (id) => tracks.get(id)?.state ?? null,
    isByHand: (id) => tracks.get(id)?.byHand === true,
    forget: (id) => { tracks.delete(id); },
    /** The Facilities whose radars were asked in the last pass: they are swept whoever looks through them (app/tickers.js). */
    facilities: () => [...facilities],
  };
}

module.exports = { createTracker, contactIdOf };
