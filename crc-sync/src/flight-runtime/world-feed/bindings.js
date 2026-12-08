'use strict';

// Track bindings (STATE-MODEL-PLAN-S2 Task 10, S5; docs/wip/DES-STATE-MODEL.md §5.9 "a binding is made, lost and made
// again without touching the facts"; questions.md Q35, Q37). The store writes them (`store.bind`), outside history.
//   by code     an ACTIVE flight with no binding binds to the one live track squawking its bound code
//               (`clearance.values.code ?? beacon`, world-reads.js codeHeldBy: the code must be this flight's, so a
//               shared code such as 1200 or 7700 binds nobody and two flights on one code bind only the lower id).
//               Two unclaimed tracks on the code: no binding, logged once per flight and code (local; 5-3-4 a: the
//               automation acquires the target squawking the code, a second one makes it a guess). A ground vehicle is
//               never a candidate (correlation-match.js).
//   kept        once made, a binding follows its track, not the code (local: the automation tracks the target it
//               acquired; an aircraft squawking 7700, 7600 or 7500, or one not yet on a newly assigned code, is still
//               the same aircraft, 5-2-3 to 5-2-5). An automatic binding moves only when its own track no longer
//               squawks the flight's code and exactly one unclaimed track does (the code found the aircraft again).
//   by hand     `bindByHand` (flight-bind, Task 12): kept while its track lives, whatever the code; never moved by
//               code (Q37). A track binds at most one flight: a track hand-bound to another flight is BAD_ARGS "bound
//               to <callsign>", one bound to another flight by code is taken and that flight unbinds (Q37).
//   gone        a bound track missing from the track store for GONE_MS unbinds (local: the track store's own stale
//               window, tracks.js STALE_MS; counted here so the bindings survive a restart while the store refills)
// Which bindings are automatic is this module's memory: those it made and those `bindByHand` made. A binding it finds
// that neither made (one from before a restart, or a `store.bind` of another caller) is classed at the first pass its
// track is live: automatic when the track squawks the flight's own code, else by hand (Ruling (lane A): a restart
// keeps an automatic binding whose track squawks another code as if by hand, which never loses the contact).

const { buildTrackIndices } = require('../../efsp/correlation-match.js');
const { codeHeldBy } = require('../../flight/world-reads.js');
const { compareIds } = require('../../flight/requests.js');
const { refuse } = require('../../flight/refusal.js');

const GONE_MS = 12000;

const boundCode = (fl) => fl.facts.clearance?.values?.code ?? fl.beacon ?? null;
const activeFlights = (world) => Object.values(world.flights).filter(f => f.life.state === 'ACTIVE').sort((a, b) => compareIds(a.id, b.id));
const trackOfFlight = (fl) => (fl.bindings.track === undefined ? null : String(fl.bindings.track));

/**
 * @param {{ store, trackStore: { get(id) }, lookupsFor: (world) => object, wallClock: { now() }, log: { warn } }} deps
 * @returns {{ reconcile(tracks, views): void, bindByHand(flightId, trackId): true|object, handBound(flightId): boolean }}
 */
function createBindings({ store, trackStore, lookupsFor, wallClock, log }) {
  const auto = new Map();          // flightId -> trackId: bindings made by code
  const hand = new Map();          // flightId -> trackId: bindings made by hand
  const missingSince = new Map();  // flightId -> wall ms its bound track was first missing
  const ambiguous = new Set();     // `${flightId} ${code}` logged

  const forget = (id) => { auto.delete(id); hand.delete(id); missingSince.delete(id); };
  const unbind = (id) => { forget(id); store.bind(id, { track: null }); };
  const bindAuto = (id, trackId) => { hand.delete(id); auto.set(id, trackId); store.bind(id, { track: trackId }); };
  const isAuto = (fl) => auto.get(fl.id) === trackOfFlight(fl);

  /** A binding neither half made, classed once its track is live (see the head). */
  function classify(flights, views, world, lookups) {
    for (const fl of flights) {
      const t = trackOfFlight(fl);
      if (t === null || auto.get(fl.id) === t || hand.get(fl.id) === t || !views.has(t)) continue;
      const code = boundCode(fl);
      const own = code !== null && views.get(t).code === code && codeHeldBy(world, code, lookups) === fl.id;
      (own ? auto : hand).set(fl.id, t);
      (own ? hand : auto).delete(fl.id);
    }
  }

  /** A bound track missing from the store: kept until GONE_MS, then unbound. @returns {boolean} still bound */
  function keepMissing(fl, now) {
    const since = missingSince.get(fl.id) ?? now;
    missingSince.set(fl.id, since);
    if (now - since < GONE_MS) return true;
    unbind(fl.id);
    return false;
  }

  /** Existing bindings claim their tracks, hand bindings first (Q37); the losers unbind. */
  function claimBound(flights, views, now) {
    const claimed = new Map();
    const bound = flights.filter(fl => trackOfFlight(fl) !== null);
    for (const fl of [...bound.filter(f => !isAuto(f)), ...bound.filter(isAuto)]) {
      const t = trackOfFlight(fl);
      if (!views.has(t)) {
        if (keepMissing(fl, now)) claimed.set(t, fl.id);
        continue;
      }
      missingSince.delete(fl.id);
      if (claimed.has(t)) {
        log.warn('a track binds one flight: binding dropped', { flightId: fl.id, track: t, keptBy: claimed.get(t) });
        unbind(fl.id);
        continue;
      }
      claimed.set(t, fl.id);
    }
    return claimed;
  }

  /** The one unclaimed track squawking `code`, null with none, 'AMBIGUOUS' with more. */
  function candidateFor(code, byBeacon, claimed) {
    const free = (byBeacon.get(code) ?? []).filter(t => !claimed.has(t));
    if (free.length === 0) return null;
    return free.length === 1 ? free[0] : 'AMBIGUOUS';
  }

  /** An unbound flight acquired by its code, or an automatic one whose track left the code moved (see the head). */
  function byCode(fl, world, lookups, views, byBeacon, claimed) {
    const code = boundCode(fl);
    const t = trackOfFlight(fl);
    if (code === null || codeHeldBy(world, code, lookups) !== fl.id) return;
    if (t !== null && (!isAuto(fl) || !views.has(t) || views.get(t).code === code)) return;
    const pick = candidateFor(code, byBeacon, claimed);
    const key = `${fl.id} ${code}`;
    if (pick === 'AMBIGUOUS') {
      if (t === null && !ambiguous.has(key)) {
        ambiguous.add(key);
        log.warn('two tracks squawk one flight\'s code: no binding', { flightId: fl.id, code, tracks: byBeacon.get(code) });
      }
      return;
    }
    ambiguous.delete(key);
    if (pick === null) return;
    if (t !== null) claimed.delete(t);
    claimed.set(pick, fl.id);
    bindAuto(fl.id, pick);
  }

  /**
   * One pass over the live picture.
   * @param {object[]} tracks the track store's tracks
   * @param {Map<string, object>} views trackId -> the track view of this pass (its `code` is the transponder's)
   */
  function reconcile(tracks, views) {
    const world = store.world();
    const lookups = lookupsFor(world);
    const flights = activeFlights(world);
    const live = new Set(flights.map(f => f.id));
    for (const id of new Set([...auto.keys(), ...hand.keys(), ...missingSince.keys()])) if (!live.has(id)) forget(id);
    classify(flights, views, world, lookups);
    const now = wallClock.now();
    const claimed = claimBound(flights, views, now);
    const { byBeacon } = buildTrackIndices(tracks, (track) => views.get(String(track.id))?.code ?? null);
    const after = store.world();
    for (const fl of activeFlights(after)) byCode(fl, after, lookupsFor(after), views, byBeacon, claimed);
  }

  /** flight-bind (Task 12; Q37). trackId null unbinds (the code may bind it again). @returns {true|object} or a Refusal */
  function bindByHand(flightId, trackId) {
    const world = store.world();
    const fl = typeof flightId === 'string' && Object.hasOwn(world.flights, flightId) ? world.flights[flightId] : null;
    if (!fl) return refuse('UNKNOWN_SUBJECT', { detail: String(flightId) });
    if (fl.life.state !== 'ACTIVE') return refuse('SUBJECT_ENDED', { detail: flightId });
    if (trackId === null) {
      unbind(flightId);
      return true;
    }
    if ((typeof trackId !== 'string' && !Number.isFinite(trackId)) || !trackStore.get(trackId)) return refuse('BAD_ARGS', { detail: `no track ${trackId}` });
    const t = String(trackId);
    const other = activeFlights(world).find(f => f.id !== flightId && trackOfFlight(f) === t);
    if (other && !isAuto(other)) return refuse('BAD_ARGS', { detail: `bound to ${other.callsign}` });
    if (other) unbind(other.id);
    forget(flightId);
    hand.set(flightId, t);
    store.bind(flightId, { track: t });
    return true;
  }

  function handBound(flightId) {
    const { flights } = store.world();
    const fl = typeof flightId === 'string' && Object.hasOwn(flights, flightId) ? flights[flightId] : null;
    return fl !== null && trackOfFlight(fl) !== null && !isAuto(fl);
  }

  return { reconcile, bindByHand, handBound };
}

module.exports = { createBindings, GONE_MS, boundCode, trackOfFlight };
