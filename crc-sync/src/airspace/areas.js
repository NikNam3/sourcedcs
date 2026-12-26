'use strict';

// The one reader of airspace (docs/wip/DES-AIRSPACE.md §1, H297): what an area is, which of its blocks run, whether a point is in
// it and whose airspace a point is in, for the loaded theater. Everything outside this folder asks here; nothing here is
// stored, "hot" least of all. A point is `{ lat, lon, altFt }`, altFt in indicated feet; one that cannot be judged answers null.

const { runningAt, comingAt } = require('./hot.js');
const { inBand } = require('./limits.js');
const { insideOutline, legsHolding, middleOf } = require('./geometry/containment.js');
const { areaAt, contains } = require('./geometry/jurisdiction.js');

/** Airspace designated from the surface (P/CG SURFACE AREA). */
const SURFACE_CLASSES = Object.freeze(['B', 'C', 'D', 'E']);

const judged = (p) => [p?.lat, p?.lon, p?.altFt].every(Number.isFinite);
const fromSurface = ({ floor }) => floor === null || floor.value === 0;

/** Whose a fixed area is, as jurisdictionAt answers it. */
const ownedBy = (zone) => ({ airspaceId: zone.airspaceId, name: zone.name, positionIds: [...zone.ownerPositionIds], airspaceClass: zone.airspaceClass });
const NO_SHIPS = Object.freeze({ over: () => null });

/** An item's state by its last answer: OK, OLD (the SOT is away, the last answer stands), NONE. */
function stateOf(known) {
  if (known?.state !== 'OK') return 'NONE';
  return known.old ? 'OLD' : 'OK';
}
const WORST_FIRST = Object.freeze(['NONE', 'OLD', 'OK']);

/**
 * @param {{ definitions, bookings, theater: () => string|null, now: () => number, groundFt: (lat, lon) => number|null,
 *   shipAreas?: { over(zone, point) } }} d `now` real ms; `shipAreas` ship-areas.js's (none: no ship has an area)
 * @returns {{ state(): 'OK'|'OLD'|'NONE', version(): string, all(): Area[], get(id): Area|null, running(id): Booking[], coming(id): Booking[],
 *   booking(id): Booking|null, isInside(id, point, band?): boolean|null, jurisdictionAt(point): object|null, inSurfaceArea(point): boolean|null,
 *   routeFixes(): object[], ownersAround(positionId): string[] }} `state()` is NONE while no theater is known; `version()` moves with the definitions and the theater; `booking()` knows those that are over too
 */
function createAreas({ definitions, bookings, theater, now, groundFt, shipAreas = NO_SHIPS }) {
  const here = () => definitions.of(theater());
  const get = (id) => here().get(id) ?? null;

  /** The booking as it is read outside: its area's limits where it has none of its own. Null for another theater's. */
  function resolved(b) {
    const area = b.theater === theater() ? get(b.airspaceId) : null;
    if (!area) return null;
    const { theater: _theater, ...rest } = b;
    return { ...rest, floor: b.floor ?? area.floor, ceiling: b.ceiling ?? area.ceiling };
  }
  const bookingsOf = (id) => bookings.all().filter(b => b.airspaceId === id).map(resolved).filter(Boolean);

  function isInside(id, point, band) {
    const area = get(id);
    if (!area || !judged(point)) return null;
    const ground = groundFt(point.lat, point.lon);
    const at = [point.lat, point.lon];
    if (area.kind === 'ROUTE') return legsHolding(area, at).some(leg => inBand(point.altFt, leg, ground));
    if (area.kind === 'JURISDICTION') return contains(area, point, ground, (x) => here().get(x));
    const outline = insideOutline(area.geometry, at);
    return outline && inBand(point.altFt, band ?? area, ground);
  }

  /** The area whose jurisdiction holds the point; null for nobody's: outside every area, or Class G (AIM 3-3-1). */
  function zoneAt(point) {
    const zone = judged(point) ? areaAt([...here().values()], point, groundFt(point.lat, point.lon)) : null;
    return zone?.airspaceClass === 'G' ? null : zone;
  }

  return {
    state: () => (theater() === null ? 'NONE' : WORST_FIRST.find(s => [definitions.known(), bookings.known()].map(stateOf).includes(s))),
    version: () => `${theater()}:${definitions.count()}`,
    all: () => [...here().values()],
    get,
    running: (id) => runningAt(bookingsOf(id), now()),
    coming: (id) => comingAt(bookingsOf(id), now()),
    booking(id) {
      const b = bookings.all().find(x => x.id === id);
      return b ? resolved(b) : null;
    },
    isInside,
    /**
     * Whose airspace the point is in. In a ship's own area (ship-areas.js) that is hers: no `airspaceId`, for no record says so, the
     * class of the area under it, and that area's own answer as `under`.
     */
    jurisdictionAt(point) {
      const zone = zoneAt(point);
      const hers = zone && shipAreas.over(zone, point);
      return hers ? { airspaceId: null, name: hers.ship, positionIds: hers.positionIds, airspaceClass: zone.airspaceClass, under: ownedBy(zone) } : zone && ownedBy(zone);
    },
    inSurfaceArea(point) {
      if (!judged(point)) return null;
      const zone = zoneAt(point);
      return zone !== null && SURFACE_CLASSES.includes(zone.airspaceClass) && fromSurface(zone);
    },
    routeFixes: () => [...here().values()].flatMap(a => (a.kind === 'ROUTE' ? a.legs.map(l => l.fix) : [])),
    /**
     * The owners of every jurisdiction area that cuts out (`excludes`) one the Position owns and has its middle inside, each once
     * (H284): an approach whose edge reaches into a second sector lies in the first.
     */
    ownersAround(positionId) {
      const zones = [...here().values()].filter(a => a.kind === 'JURISDICTION');
      const own = zones.filter(a => a.ownerPositionIds.includes(positionId));
      const isAround = (a) => own.some(o => a.excludes.includes(o.airspaceId) && insideOutline(a.geometry, middleOf(o.geometry)) === true);
      return [...new Set(zones.filter(isAround).flatMap(a => a.ownerPositionIds))];
    },
  };
}

module.exports = { createAreas };
