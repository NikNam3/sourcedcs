'use strict';

// The real Lookups (STATE-MODEL-PLAN-S2 Task 8; the S2 handoff's table; questions.md Q16, Q26, Q30, Q32, Q35): every
// question the flight machines ask, answered from the facility directory, the position stores, the radar picture
// through the track view, the airspace reader and the point index. They answer only for what is outside the world
// (mid review R2 M6): a read of the world the machines hold is src/flight/world-reads.js, over the world the caller
// passes. `createLookups(deps)` answers `(world) => Lookups`; the bound world is read only for a flight's track binding
// (`bindings.track`, which only the world's bind items change) and handed to the late-bound plan readers. Every lookup
// of an unknown id answers null, [] or false.
//
//   isPosition roleOf positionsWithRole facilityOf mayCreate fieldOf runwayEnds fieldsOf towered runwayOwner
//   movementAreaOwner luawRules   the directory (facility files)
//   shipIds shipOf shipsOf steeringOf catapultsOf tankersMax tankerCallsign isClearOfLandingArea   the directory (directory-ships.js)
//   shipMotion(ship)        what the ship does in DCS, `{ state }`: ON_THE_WAY, TURNING, STEADYING, STEADY or LOST; null while
//                           nobody measures it (late-bound, optional: carrier backend 3)
//   shipPosition(ship)      where she is in DCS, `{ lat, lon, headingDeg, kt }`, true; null while nobody measures it (late-bound,
//                           optional: carrier backend 3)
//   shipSteering(ship)      how she is steered, for her panels; null: nobody steers her (late-bound: ships/steering/index.js viewOf)
//   deckUnits(ship)         the aircraft DCS shows standing on her deck, `{ here: [{ unit, type, f, r, h }], left: [{ unit, at, isLanded }] }` (late-bound:
//                           ships/deck/units.js); deckPlanOf(ship) the directory's
//   shipTankers(ship)       what crc-sync does with her recovery tankers, for her panels; null: she has none (late-bound: ships/tanker/index.js viewOf)
//   finalBearing(ship)      her final bearing, magnetic: planned, or while she is on the wind; else null (late-bound, optional: ships/index.js)
//   codeOfSide(ship, side)  the squawk that side number always has, or null (docs/adr/0231)
//   unit(id)                what DCS calls one of its units, `{ callsign, type, group, side, isUnread }` (`side`: ships/nose-numbers.js), or null: for the aircraft on her own deck
//                           only (ship-aircraft/link-due.js), never for a radar contact
//   minutesToDeck(ship, id)  how long until the flight on its approach passes her deck; null: not known (late-bound, optional: ships/tanker/)
//   coastNm(lat, lon)       NM to the nearest coast, 0 over land; null where it is not known (late-bound, optional: ship/sea.js)
//   staffed(pos) holderHats(pos)  staffing.js
//   releaseOwner(end)       the directory's, or the Center covering it while it is an empty approach (approach-cover.js,
//                           H284)
//   isFix(name)             a mission nav point or a ROUTE fix of the point index; not an airport
//   isAirport(name)         an airport of the mission by its ICAO (the point index): a direct may go to one (4-4-6)
//   routes(from, flightId, destinationField)  the file's transfers with an empty approach's worked by the Center covering
//                           it (approach-cover.js, H284), then with a flight and its track the
//                           routes by the next airspace not worked by the same controller (receivers.js, S2), their flow by `destinationField` (the
//                           caller's world-reads.js destinationFieldOf; null: unknown); outside every area is
//                           nobody's (Class G, Task 16), so the areas reader answers no area there
//   noRouteWhy(from, flightId, to)   whose airspace is next and how far, when that is why there is no route (receivers.js noRouteBecause)
//   ownAreas(pos)           which areas the way of a flight at `pos` leads through without a handoff (receivers.js passedBy)
//   planTarget(id)          planTargetOf (late-bound, P4; null until Task 14 binds it)
//   filedPlan(id)           filedPlanOf (late-bound): the filed plan's `{ departure, destination, route }`, null without one
//   adoptablePlan(id, hat)  adoptablePlanOf (late-bound, optional): the planRef of the one filed plan the flight with no
//                           plan adopts on `hat`'s IFR clearance or `IFR` (plans/adopt.js, H193; ADR 0191 §7), else null
//   daylight(field, now)    sun.js at the field's first runway threshold, mission time
//   track(id)               the flight's bound track (S5 `bindings.track`) as the track view saw it at its last update;
//                           null until Task 10's feed has passed the track to `trackOf` (a lookup takes no sample, R2 M11).
//                           Without a return it is the coasting track (`coasting: true`, tracker/index.js), then null
//   aircraft(id)            the simulated aircraft that flies it, wherever the radars see it (its pilot's and the automatic
//                           controller's view, docs/adr/0194), else `track`
//   canTaxi(id, args)       whether there is a way over the taxiways of `args.route` from where the simulated aircraft stands (ground/route.js,
//                           late-bound, optional: canTaxiOf); true where nobody is moved on our word
//   procedure(type, end)    the published approach (late-bound, optional: approaches/approaches.js procedureOf), or null
//   inAirspace(id, pos)     the Position owns the area at the track's point (the IN_AIRSPACE trigger), by the same
//                           reader as `routes` (Q30, R2 M8), or covers an empty approach that owns it (H284)
//   classAt(id)             the airspace class at the track's point (3-2-1), null where none, unclassified or no track
//   airspace(id) classB() irRoutes() hotAirspaces()   airspace-lookups.js
//   isSharedCode(code)      a code no flight holds as its own (us-special-codes.js SHARED_CODES; ADR 0175 §7, Q35),
//                           read by world-reads.js codeHeldBy
//   freeCode()              a discrete code nobody holds, or null (code-allocator.js free): for a flight that needs one now
//   neverAssignedWhy(code)  why a controller may not assign the code, or null (us-special-codes.js NEVER_ASSIGNED;
//                           JO 7110.65BB 5-2-3..5-2-6), read by the clearance and the create (CODE_NOT_ASSIGNED)

const { daylight: sunDaylight } = require('../flight/sun.js');
const { crossFacilityRoutes, noRouteBecause, passedBy } = require('../flight/receivers.js');
const { clearedFtFrom } = require('../flight/read-subject.js');
const { isSharedCode, neverAssignedWhy } = require('../codes/us-special-codes.js');
const { createStaffing } = require('./staffing.js');
const { createApproachCover, withCover } = require('./approach-cover.js');
const { airspaceLookups } = require('./airspace-lookups.js');
const { fixAt } = require('./track-geometry.js');
const { trackIdOf } = require('../traffic/as-track.js');
const { createThinker } = require('./ships/deck/thinker.js');

const DEPS = ['directory', 'positionStores', 'trackStore', 'trackView', 'pointIndex', 'airspaces', 'planTargetOf', 'filedPlanOf'];
const NO_UNITS = Object.freeze({ here: Object.freeze([]), left: Object.freeze([]) });
const own = (table, id) => (typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : null);

/**
 * The airspace reader (src/airspace/areas.js) as receivers.js reads it (Q30): the area at a point, one entry per Facility its
 * owners sit in; none outside every area (Class G).
 */
const areasOf = (airspaces, facilityOf) => ({
  areaAt(point) {
    const owners = new Map();
    for (const id of airspaces.jurisdictionAt(point)?.positionIds ?? []) owners.set(facilityOf(id), [...(owners.get(facilityOf(id)) ?? []), id]);
    return [...owners].map(([facilityId, ownerPositionIds]) => ({ facilityId, ownerPositionIds }));
  },
});

/**
 * @param {{ directory, positionStores: Map<string, PositionStore>, trackStore: { get(id) }, trackView, pointIndex:
 *   () => object|null, airspaces, planTargetOf: (flightId, world) => string|null, filedPlanOf: (flightId, world) =>
 *   { departure: string|null, destination: string|null, route: string|null }|null }} deps `planTargetOf` and `filedPlanOf` are bound late
 *   (`() => null` until the plan link exists, P4)
 * @returns {((world: object) => object) & { cover: { coverOf(pos): string[], centersOf(pos): string[] }, areas: {
 *   areaAt(point) } }} Lookups bound to `world`; `cover` approach-cover.js's, for the plan link; `areas` areasOf's
 */
function createLookups(deps) {
  const missing = DEPS.filter(k => deps[k] === undefined || deps[k] === null);
  if (missing.length) throw new Error(`createLookups: missing ${missing.join(', ')}`);
  const { directory: D, positionStores, trackStore, trackView, pointIndex, airspaces, planTargetOf, filedPlanOf } = deps;
  const adoptablePlanOf = deps.adoptablePlanOf ?? (() => null);
  const procedureOf = deps.procedureOf ?? (() => null);
  const freeCode = deps.freeCode ?? (() => null);
  const canTaxiOf = deps.canTaxiOf ?? (() => true);
  const coastViewOf = deps.coastViewOf ?? (() => null);
  const noseOf = deps.noseOf ?? (() => ({ side: null, isUnread: false }));
  const shipMotionOf = deps.shipMotionOf ?? (() => null);
  const shipPositionOf = deps.shipPositionOf ?? (() => null);
  const finalBearingOf = deps.finalBearingOf ?? (() => null);
  const shipSteeringOf = deps.shipSteeringOf ?? (() => null);
  const shipTankersOf = deps.shipTankersOf ?? (() => null);
  const deckUnitsOf = deps.deckUnitsOf ?? (() => NO_UNITS);
  const deckThoughtOf = deps.deckThoughtOf ?? createThinker().of;
  const minutesToDeckOf = deps.minutesToDeckOf ?? (() => null);
  const coastNmAt = deps.coastNmAt ?? (() => null);
  const staffing = createStaffing({ directory: D, positionStores });
  const cover = createApproachCover({ directory: D, airspaces, staffed: staffing.staffed });
  const areas = areasOf(airspaces, D.facilityOf);
  const ofAirspace = airspaceLookups(airspaces);

  const lookupsFor = (world) => {
    const flight = (id) => own(world.flights, id);

    function track(id) {
      const trackId = flight(id)?.bindings?.track;
      if (trackId === undefined || trackId === null) return coastViewOf(id);
      // a lookup is a read: the view Task 10's feed built at the last update, none before it (R2 M11; Q32 b)
      return trackStore.get(trackId) ? trackView.viewOf(trackId) ?? null : null;
    }

    const aircraft = (id) => trackView.viewOf(trackIdOf({ id })) ?? track(id);

    /** The Positions the controller at `pos` works, `pos` first; a Position nobody works is alone. */
    const hatsAt = (pos) => [pos, ...staffing.holderHats(pos).filter(p => p !== pos)];
    const ownAreas = (pos) => passedBy({ facilityId: D.facilityOf(pos), hats: hatsAt(pos), inboundOf: D.inboundOf });

    function routes(from, flightId, destinationField = null) {
      const mine = withCover(from, D.transfersFrom, cover);
      const q = airspaceQuestion(from, flightId);
      return q ? [...mine, ...crossFacilityRoutes({ ...q, destinationField, fieldsOfFacility: D.fieldsOfFacility })] : mine;
    }

    /** What receivers.js wants to know for a flight `from` hands on by the airspace; null for one with no track. */
    function airspaceQuestion(from, flightId) {
      const t = flightId === undefined || flightId === null ? null : track(flightId);
      return t && { from, fromFacility: D.facilityOf(from), hats: hatsAt(from), track: t,
        clearedFt: clearedFtFrom(t.altFt, flight(flightId).facts.vertical), areas, outboundOf: D.outboundOf, inboundOf: D.inboundOf };
    }

    function noRouteWhy(from, flightId, to) {
      const q = airspaceQuestion(from, flightId);
      return q ? noRouteBecause(q, to) : null;
    }

    function daylight(field, now) {
      const end = D.endsOfField(field)[0];
      const at = end === undefined ? null : D.endGeometry(end).threshold;
      return at && Number.isFinite(now) ? sunDaylight(at.lat, at.lon, now) : null;
    }

    const pointOf = (t) => ({ lat: t.lat, lon: t.lon, altFt: t.altFt });

    function inAirspace(id, pos) {
      const t = track(id);
      return !!t && areas.areaAt(pointOf(t)).some(a => a.ownerPositionIds.some(o => o === pos || cover.coverOf(o).includes(pos)));
    }

    function classAt(id) {
      const t = track(id);
      return t ? airspaces.jurisdictionAt(pointOf(t))?.airspaceClass ?? null : null;
    }

    return {
      ...ofAirspace,
      isPosition: D.isPosition,
      roleOf: D.roleOf,
      positionsWithRole: D.positionsWithRole,
      facilityOf: D.facilityOf,
      mayCreate: D.mayCreate,
      staffed: staffing.staffed,
      holderHats: staffing.holderHats,
      routes,
      noRouteWhy,
      ownAreas,
      isFix: (name) => fixAt(pointIndex(), name) !== null,
      isAirport: (name) => typeof name === 'string' && (pointIndex()?.airports.has(name.trim().toUpperCase()) ?? false),
      fieldOf: D.fieldOf,
      procedure: procedureOf,
      runwayEnds: D.runwayEnds,
      fieldsOf: D.fieldsOf,
      ownersOf: (airspaceId) => airspaces.get(airspaceId)?.ownerPositionIds ?? [],
      shipIds: D.shipIds,
      shipOf: D.shipOf,
      shipsOf: D.shipsOf,
      steeringOf: D.steeringOf,
      catapultsOf: D.catapultsOf,
      tankersMax: D.tankersMax,
      tankerCallsign: D.tankerCallsign,
      isClearOfLandingArea: D.isClearOfLandingArea,
      shipMotion: shipMotionOf,
      shipPosition: shipPositionOf,
      shipSteering: shipSteeringOf,
      finalBearing: finalBearingOf,
      minutesToDeck: minutesToDeckOf,
      shipTankers: shipTankersOf,
      deckPlanOf: D.deckPlanOf,
      deckUnits: deckUnitsOf,
      deckThought: deckThoughtOf,
      codeOfSide: D.codeOfSide,
      unit(id) {
        const t = trackStore.get(id);
        return t ? { callsign: t.callsign ?? null, type: t.type ?? null, group: t.group ?? null, ...noseOf(t.name ?? null) } : null;
      },
      coastNm: coastNmAt,
      towered: D.towered,
      runwayOwner: D.runwayOwner,
      movementAreaOwner: D.movementAreaOwner,
      releaseOwner(end) {
        const owner = D.releaseOwner(end);
        const centers = owner === null ? [] : cover.coverOf(owner);
        return centers.length === 1 ? centers[0] : owner;
      },
      luawRules: D.luawRules,
      planTarget: (id) => (flight(id) ? planTargetOf(id, world) ?? null : null),
      filedPlan: (id) => filedPlanOf(id, world) ?? null,
      adoptablePlan: (id, hat) => (flight(id) ? adoptablePlanOf(id, hat, world) ?? null : null),
      daylight,
      track,
      aircraft,
      canTaxi: (id, args) => canTaxiOf(aircraft(id), args),
      inAirspace,
      classAt,
      isSharedCode,
      neverAssignedWhy,
      freeCode,
    };
  };
  // The cover outside a world (ADR 0191 §2, §5): the plan link posts an empty approach's pickup HELD by its Center
  lookupsFor.cover = { coverOf: cover.coverOf, centersOf: cover.centersOf };
  // The areas reader the routes between Facilities use: whose airspace a point is in (src/automation/, src/traffic/)
  lookupsFor.areas = areas;
  lookupsFor.shipPosition = shipPositionOf; // outside a world too: a ship's own area (src/airspace/ship-areas.js)
  return lookupsFor;
}

module.exports = { createLookups };
