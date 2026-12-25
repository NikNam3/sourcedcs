'use strict';

// Track bindings (STATE-MODEL-PLAN-S2 Task 10, S5; docs/wip/DES-STATE-MODEL.md §5.9 "a binding is made, lost and made
// again without touching the facts"; questions.md Q35, Q37). The store writes them (`store.bind`), outside history:
// `bindings.track`, and `bindings.byHand: true` beside it for a controller's binding (record-shape.js), so a hand
// binding stays one across a restart.
//   by code     an ACTIVE flight with no binding binds to the one live track squawking its bound code
//               (`clearance.values.code ?? beacon`, world-reads.js codeHeldBy: the code must be this flight's, so a
//               shared code such as 1200 or 7700 binds nobody and two flights on one code bind only the lower id).
//               Several unclaimed tracks on the code (a formation whose wingmen squawk the lead's code): the one whose
//               DCS unit leads the group binds (end review R3a M4; H207: the lead squawks, STARS tracks the lead; local):
//               the group is the flight's `bindings.group` (H211, S5), else the one DCS group every candidate is in; its
//               lead is its live unit with the lowest `numberInGroup` (DCS's first live unit, tracks.js). With no group
//               answer, or a lead that is not a candidate: no binding, logged once per flight and code (local; 5-3-4 a:
//               the automation acquires the target squawking the code, a second one makes it a guess; never a first
//               match). A ground vehicle is never a candidate (correlation-match.js).
//               Asked of the radars (docs/adr/0213), only a contact they have now counts.
//   kept        once made, a binding follows its track, not the code (local: the automation tracks the target it
//               acquired; an aircraft squawking 7700, 7600 or 7500, or one not yet on a newly assigned code, is still
//               the same aircraft, 5-2-3 to 5-2-5). An automatic binding moves when its own track no longer squawks the
//               flight's code and exactly one unclaimed track does (the code found the aircraft again).
//   followed    (docs/adr/0213) the track is what the radars of the controlling Facility return, tracker/ decides which: the
//               contact squawking the flight's own code is always its, and without the code the return nearest the
//               predicted place, which may be another aircraft. The binding names the contact of the last return. It goes
//               as the track starts to coast, and the track is `lost` when it goes to the Coast list; while it coasts a
//               return near its predicted place takes the binding up again, and its code does at any time.
//   by hand     `bindByHand` (flight-bind, Task 12): never moved by code while bound (Q37). A track binds at most one flight:
//               a track hand-bound to another flight is BAD_ARGS "bound to <callsign>", one bound to another flight by
//               code is taken and that flight unbinds (Q37).
//   gone        where no radar is asked (nobody works the Facility, or it has none) the strip follows its aircraft: a bound
//               track the track store has dropped (tracks.js STALE_MS, 12 s) is gone at once, and `reconcile` answers its
//               flights for the feed to drop (`drop`: radarId lost first, ticker.js).
//   filling     no silence is counted, and no track ages, while the track source is not live (end review R3a I3): from the
//               feed's start or a track-store clear (tracks.js `clears`: a gRPC connect, a mission load, which keep
//               the DCS unit ids, ADR 0094) until the picture has refilled, STALE_MS after the first pass that has any
//               track again (the source's first update; local; simulated aircraft are not the source's). Until then a bound track missing from the picture is
//               kept (no lost/regained pair, a hand binding stays one) unless it was seen since and then dropped by
//               the store (it really left).

const { buildTrackIndices } = require('./correlation-match.js');
const { codeHeldBy } = require('../../flight/world-reads.js');
const { compareIds } = require('../../flight/requests.js');
const { refuse } = require('../../flight/refusal.js');

const GROUND_UNIT = 3;    // DCS unit categories (grpc-client.js)
const SHIP = 4;
const STALE_MS = 12000; // tracks.js STALE_MS: the track store drops a track not updated within it

const boundCode = (fl) => fl.facts.clearance?.values?.code ?? fl.beacon ?? null;
const activeFlights = (world) => Object.values(world.flights).filter(f => f.life.state === 'ACTIVE').sort((a, b) => compareIds(a.id, b.id));
const trackOfFlight = (fl) => (fl.bindings.track === undefined ? null : String(fl.bindings.track));
const isHand = (fl) => fl.bindings.byHand === true;

/** A DCS group id or unit number as the track store keeps it: a positive integer, else unknown. */
const dcsNumber = (x) => (Number.isSafeInteger(x) && x > 0 ? x : null);

/**
 * The DCS groups of the picture (see the head, "by code").
 * @param {object[]} tracks the track store's tracks (`group`, `numberInGroup`: tracks.js)
 * @returns {{ groupOf: Map<string, string>, leadOf: Map<string, string> }} trackId -> group id; group id -> the track
 *   of its live unit with the lowest number
 */
function groupLeads(tracks) {
  const groupOf = new Map();
  const leadOf = new Map();
  const numberOf = new Map();
  for (const track of tracks) {
    const group = dcsNumber(track.group);
    const n = dcsNumber(track.numberInGroup);
    if (group === null || n === null) continue;
    const id = String(track.id);
    const g = String(group);
    groupOf.set(id, g);
    if (!leadOf.has(g) || n < numberOf.get(g)) {
      leadOf.set(g, id);
      numberOf.set(g, n);
    }
  }
  return { groupOf, leadOf };
}

/**
 * @param {{ store, trackStore: { get(id), clears: number }, tracker: object (tracker/index.js), viewOf: (trackId) => object|null,
 *   lookupsFor: (world) => object, wallClock: { now() }, log: { warn } }} deps
 * @returns {{ reconcile(tracks, views): { gone: string[], lost: string[] }, drop(flightId): void, bindByHand(flightId, trackId): true|object,
 *   handBound(flightId): boolean }}
 */
function createBindings({ store, trackStore, tracker, viewOf, lookupsFor, wallClock, log }) {
  if (!Number.isInteger(trackStore.clears)) throw new Error('createBindings: trackStore.clears is the count of its clear() (tracks.js)');
  const ambiguous = new Set();     // `${flightId} ${code}` logged
  const everSeen = new Set();      // track ids seen in the picture during the refill window
  let clears = null;               // trackStore.clears at the last pass (null: no pass yet)
  let refillFrom = null;           // wall ms of the first pass with a DCS track since the start or the last clear

  const unbind = (id) => { store.bind(id, { track: null, byHand: null }); };
  const drop = (id) => { unbind(id); tracker.forget(id); };

  /** The flight's track is at this contact now. */
  function see(fl, trackId, views, byHand) {
    tracker.saw(fl, trackId, { track: trackStore.get(trackId), view: views.get(trackId) ?? null, byHand });
  }

  /** @returns {boolean} the track source is live: the picture has refilled since the start or the last clear */
  function sourceLive(tracks, now) {
    if (trackStore.clears !== clears) {
      clears = trackStore.clears;
      refillFrom = null;
      everSeen.clear();
    }
    if (refillFrom === null && tracks.some(t => t.simulated !== true)) refillFrom = now;
    return refillFrom !== null && now - refillFrom >= STALE_MS;
  }

  /** A bound track not in the picture is gone (see the head). */
  const gone = (t, live) => live || everSeen.has(t);

  /** Whether the radars have the flight's contact and it needs no looking for; a newer return is noted. */
  function isFollowed(fl, t, views) {
    const code = boundCode(fl);
    if (!views.has(t) || !tracker.follows(fl, t, !isHand(fl) && code !== null && views.get(t).code === code)) return false;
    if (tracker.isNewer(fl, t)) see(fl, t, views, isHand(fl));
    return true;
  }

  /**
   * Existing bindings claim their tracks, hand bindings first (Q37); a second binding on a track unbinds.
   * @returns {{ claimed: Map<string, string>, gone: string[], open: object[] }} `open` the flights whose next return is to be found
   */
  function claimBound(flights, views, live) {
    const claimed = new Map();
    const dropped = [];
    const open = [];
    const bound = flights.filter(fl => trackOfFlight(fl) !== null);
    for (const fl of [...bound.filter(isHand), ...bound.filter(f => !isHand(f))]) {
      const t = trackOfFlight(fl);
      const isAsked = tracker.returnsOf(fl) !== null;
      if (!isAsked && !views.has(t)) {
        if (gone(t, live)) dropped.push(fl.id);
        else { tracker.wait(fl, t, isHand(fl)); claimed.set(t, fl.id); }
        continue;
      }
      if (claimed.has(t)) {
        log.warn('a track binds one flight: binding dropped', { flightId: fl.id, track: t, keptBy: claimed.get(t) });
        drop(fl.id);
        continue;
      }
      if (!isAsked) see(fl, t, views, isHand(fl));
      else if (!isFollowed(fl, t, views)) {
        if (!live || !tracker.has(fl.id)) tracker.wait(fl, t, isHand(fl));
        if (live) { open.push(fl); continue; }
      }
      claimed.set(t, fl.id);
    }
    return { claimed, gone: dropped, open };
  }

  /** The one unclaimed track squawking `code` or the one leading their group, null with none, 'AMBIGUOUS' with more. */
  function candidateFor(fl, code, byBeacon, claimed, leads) {
    const isSeen = (t) => tracker.returnsOf(fl) === null || tracker.isThere(fl, t);
    const free = (byBeacon.get(code) ?? []).filter(t => !claimed.has(t) && isSeen(t));
    if (free.length <= 1) return free.length === 0 ? null : free[0];
    const groups = new Set(free.map(t => leads.groupOf.get(t) ?? null));
    const group = fl.bindings.group ?? (groups.size === 1 ? [...groups][0] : null);
    const lead = group === null ? undefined : leads.leadOf.get(String(group));
    return lead !== undefined && free.includes(lead) ? lead : 'AMBIGUOUS';
  }

  /** An unbound flight acquired by its code, or an automatic one whose track left the code moved (see the head). */
  function byCode(fl, world, lookups, views, byBeacon, claimed, leads) {
    const code = boundCode(fl);
    const t = trackOfFlight(fl);
    if (code === null || codeHeldBy(world, code, lookups) !== fl.id) return;
    if (t !== null && (isHand(fl) || !views.has(t) || views.get(t).code === code)) return;
    const pick = candidateFor(fl, code, byBeacon, claimed, leads);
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
    if (claimed.get(t) === fl.id) claimed.delete(t);
    claimed.set(pick, fl.id);
    store.bind(fl.id, { track: pick, byHand: null });
    see(fl, pick, views, false);
  }

  /** The next return of the flights nothing claimed yet, and of the coasting ones (tracker/correlate.js). */
  function search(open, world, lookups, views, claimed) {
    const settled = new Set(claimed.values());
    const coasting = activeFlights(world).filter(fl => trackOfFlight(fl) === null && tracker.stateOf(fl.id) === 'CST' && tracker.returnsOf(fl) !== null);
    const looking = [...open, ...coasting].filter(fl => !settled.has(fl.id));
    if (looking.length === 0) return;
    const contactOf = (t) => ([undefined, GROUND_UNIT, SHIP].includes(trackStore.get(t)?.category) ? null : views.get(t) ?? null);
    const found = tracker.search(looking, claimed, contactOf, (code) => codeHeldBy(world, code, lookups));
    for (const fl of looking) {
      const t = found.get(fl.id);
      if (t === undefined) continue;
      const byHand = tracker.isByHand(fl.id);
      if (trackOfFlight(fl) !== t) store.bind(fl.id, { track: t, byHand: byHand ? true : null });
      claimed.set(t, fl.id);
      see(fl, t, views, byHand);
    }
  }

  /** Every track a pass older but those `gone` already. @returns {string[]} the flights whose radar contact is lost now */
  function ageAll(goneIds) {
    const lost = [];
    for (const fl of activeFlights(store.world()).filter(f => !goneIds.includes(f.id))) {
      const before = tracker.stateOf(fl.id);
      const state = tracker.age(fl);
      if (state === null || state === 'TRACKED') continue;
      if (trackOfFlight(fl) !== null) unbind(fl.id);
      if (state !== 'CST' && before !== 'LIST') lost.push(fl.id);
    }
    return lost;
  }

  /**
   * One pass over the live picture.
   * @param {object[]} tracks the track store's tracks
   * @param {Map<string, object>} views trackId -> the track view of this pass (its `code` is the transponder's)
   * @returns {{ gone: string[], lost: string[] }} `gone`: the flights whose bound track the store dropped, still bound, for
   *   the feed to `drop` after radarId lost; `lost`: those whose track has had no return for too long, unbound already
   */
  function reconcile(tracks, views) {
    const live = sourceLive(tracks, wallClock.now());
    if (!live) for (const t of views.keys()) everSeen.add(t);
    else everSeen.clear();                       // past the refill window every missing track is gone
    const flights = activeFlights(store.world());
    tracker.begin(store.world(), flights);
    const { claimed, gone: dropped, open } = claimBound(flights, views, live);
    const { byBeacon } = buildTrackIndices(tracks, (track) => views.get(String(track.id))?.code ?? null);
    const leads = groupLeads(tracks);
    const after = store.world();
    const lookups = lookupsFor(after);
    for (const fl of activeFlights(after)) byCode(fl, after, lookups, views, byBeacon, claimed, leads);
    search(open, after, lookups, views, claimed);
    return { gone: dropped, lost: ageAll(dropped) };
  }

  /** flight-bind (Task 12; Q37). trackId null unbinds (the code may bind it again). @returns {true|object} or a Refusal */
  function bindByHand(flightId, trackId) {
    const world = store.world();
    const fl = typeof flightId === 'string' && Object.hasOwn(world.flights, flightId) ? world.flights[flightId] : null;
    if (!fl) return refuse('UNKNOWN_SUBJECT', { detail: String(flightId) });
    if (fl.life.state !== 'ACTIVE') return refuse('SUBJECT_ENDED', { detail: flightId });
    if (trackId === null) {
      drop(flightId);
      return true;
    }
    if ((typeof trackId !== 'string' && !Number.isFinite(trackId)) || !trackStore.get(trackId)) return refuse('BAD_ARGS', { detail: `no track ${trackId}` });
    const t = String(trackId);
    const other = activeFlights(world).find(f => f.id !== flightId && trackOfFlight(f) === t);
    if (other && isHand(other)) return refuse('BAD_ARGS', { detail: `bound to ${other.callsign}` });
    if (other) drop(other.id);
    store.bind(flightId, { track: t, byHand: true });
    see(fl, t, new Map([[t, viewOf(t)]]), true);
    return true;
  }

  function handBound(flightId) {
    const { flights } = store.world();
    const fl = typeof flightId === 'string' && Object.hasOwn(flights, flightId) ? flights[flightId] : null;
    return fl !== null && trackOfFlight(fl) !== null && isHand(fl);
  }

  return { reconcile, drop, bindByHand, handBound };
}

module.exports = { createBindings, STALE_MS, boundCode, trackOfFlight };
