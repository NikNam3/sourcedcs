'use strict';

// The real Lookups (STATE-MODEL-PLAN-S2 Task 8; the S2 handoff's table; questions.md Q16, Q26, Q30, Q32, Q35): every
// question the flight machines ask, answered from the facility directory, the position stores, the radar picture
// through the track view, the airspace registry, the point index and the world the lookups are bound to.
// `createLookups(deps)` answers `(world) => Lookups`. Every lookup of an unknown id answers null, [] or false.
//
//   isPosition roleOf positionsWithRole facilityOf mayCreate fieldOf runwayEnds fieldsOf towered runwayOwner
//   movementAreaOwner releaseOwner luawRules   the directory (facility files)
//   staffed(pos)            staffing.js
//   isFix(name)             a mission nav point or a ROUTE fix of the point index (route-geometry.js); not an airport
//   routes(from, flightId)  the file's transfers, then with a flight and its track the cross-Facility routes by the next
//                           airspace (receivers.js, S2); the areas reader drops `jurisdictionAt`'s fallback (Q30)
//   departureField(id)      the surface's field (surface-field.js: the end on the ground, else departedFrom, Q26), else
//                           the filed plan's departure aerodrome when it is a directory field
//   destinationField(id)    the clearance's limit, else its destination, the first that is a directory field; else the
//                           filed plan's destination when it is one (receivers.js `flow`, Task 7)
//   planTarget(id)          planTargetOf (late-bound, P4; null until Task 14 binds it)
//   releaseSwitch(end)      the world's place fact `places[end].facts.releaseSwitch.state`
//   daylight(field, now)    sun.js at the field's first runway threshold, mission time
//   track(id)               the flight's bound track (S5 `bindings.track`) as the track view saw it at its last update;
//                           null until Task 10's feed has passed the track to `trackOf` (a lookup takes no sample, R2 M11)
//   inAirspace(id, pos)     the Position owns the area at the track's point (the IN_AIRSPACE trigger), by the same
//                           reader as `routes`: the fallback Facility's answer is no area (Q30, R2 M8)
//   codeHeldBy(code)        the ACTIVE flight whose bound code (`clearance.values.code ?? beacon`) it is; a shared code
//                           is nobody's (us-special-codes.js SHARED_CODES; ADR 0175 §7, Q35)

const { daylight: sunDaylight } = require('../flight/sun.js');
const { crossFacilityRoutes } = require('../flight/receivers.js');
const { surfaceDepartureField } = require('../flight/facts/surface-field.js');
const { isSharedCode } = require('../efsp/us-special-codes.js');
const { createStaffing } = require('./staffing.js');
const { fixAt } = require('./track-geometry.js');

const DEPS = ['directory', 'positionStores', 'trackStore', 'trackView', 'pointIndex', 'airspaces', 'planTargetOf', 'filedPlanOf'];
const own = (table, id) => (typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : null);

/** The airspace store as receivers.js reads it (Q30): the area at a point, without the fallback answer. */
const areasOf = (airspaces) => ({
  areaAt(point) {
    const j = airspaces.jurisdictionAt(point);
    return !j || j.fallback ? [] : [{ facilityId: j.facilityId, ownerPositionIds: [...j.positionIds] }];
  },
});

/**
 * @param {{ directory, positionStores: Map<string, PositionStore>, trackStore: { get(id) }, trackView, pointIndex:
 *   () => object|null, airspaces, planTargetOf: (flightId, world) => string|null, filedPlanOf: (flightId, world) =>
 *   { departure: string|null, destination: string|null }|null }} deps `planTargetOf` and `filedPlanOf` are bound late
 *   (`() => null` until the plan link exists, P4)
 * @returns {(world: object) => object} Lookups bound to `world`
 */
function createLookups(deps) {
  const missing = DEPS.filter(k => deps[k] === undefined || deps[k] === null);
  if (missing.length) throw new Error(`createLookups: missing ${missing.join(', ')}`);
  const { directory: D, positionStores, trackStore, trackView, pointIndex, airspaces, planTargetOf, filedPlanOf } = deps;
  const staffing = createStaffing({ directory: D, positionStores });
  const areas = areasOf(airspaces);
  const isField = (f) => typeof f === 'string' && D.towered(f) !== null;

  return (world) => {
    const flight = (id) => own(world.flights, id);
    const filed = (id) => filedPlanOf(id, world) ?? null;

    function track(id) {
      const trackId = flight(id)?.bindings?.track;
      if (trackId === undefined || trackId === null) return null;
      // a lookup is a read: the view Task 10's feed built at the last update, none before it (R2 M11; Q32 b)
      return trackStore.get(trackId) ? trackView.viewOf(trackId) ?? null : null;
    }

    function departureField(id) {
      const f = flight(id);
      if (!f) return null;
      const dep = filed(id)?.departure;
      return surfaceDepartureField(f.facts.surface, D) ?? (isField(dep) ? dep : null);
    }

    function destinationField(id) {
      const f = flight(id);
      if (!f) return null;
      const v = f.facts.clearance?.values ?? {};
      return [v.limit, v.destination, filed(id)?.destination].find(isField) ?? null;
    }

    function routes(from, flightId) {
      const mine = D.transfersFrom(from);
      const t = flightId === undefined || flightId === null ? null : track(flightId);
      if (!t) return mine;
      return [...mine, ...crossFacilityRoutes({ from, fromFacility: D.facilityOf(from), track: t, areas,
        outboundOf: D.outboundOf, inboundOf: D.inboundOf, destinationField: destinationField(flightId),
        fieldsOfFacility: D.fieldsOfFacility })];
    }

    function daylight(field, now) {
      const end = D.endsOfField(field)[0];
      const at = end === undefined ? null : D.endGeometry(end).threshold;
      return at && Number.isFinite(now) ? sunDaylight(at.lat, at.lon, now) : null;
    }

    function inAirspace(id, pos) {
      const t = track(id);
      return !!t && areas.areaAt({ lat: t.lat, lon: t.lon, altFt: t.altFt }).some(a => a.ownerPositionIds.includes(pos));
    }

    function codeHeldBy(code) {
      if (typeof code !== 'string' || !code || isSharedCode(code)) return null;
      const holder = Object.values(world.flights).find(f => f.life.state === 'ACTIVE'
        && (f.facts.clearance?.values?.code ?? f.beacon) === code);
      return holder ? holder.id : null;
    }

    return {
      isPosition: D.isPosition,
      roleOf: D.roleOf,
      positionsWithRole: D.positionsWithRole,
      facilityOf: D.facilityOf,
      mayCreate: D.mayCreate,
      staffed: staffing.staffed,
      routes,
      isFix: (name) => fixAt(pointIndex(), name) !== null,
      fieldOf: D.fieldOf,
      runwayEnds: D.runwayEnds,
      fieldsOf: D.fieldsOf,
      towered: D.towered,
      runwayOwner: D.runwayOwner,
      movementAreaOwner: D.movementAreaOwner,
      releaseOwner: D.releaseOwner,
      luawRules: D.luawRules,
      departureField,
      destinationField,
      planTarget: (id) => (flight(id) ? planTargetOf(id, world) ?? null : null),
      releaseSwitch: (end) => own(world.places, end)?.facts?.releaseSwitch?.state ?? null,
      daylight,
      track,
      inAirspace,
      codeHeldBy,
    };
  };
}

module.exports = { createLookups };
