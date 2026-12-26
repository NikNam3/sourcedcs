'use strict';

// A ship's own airspace (docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md §4; docs/adr/0222): a circle round her, from
// the surface up, limited to the areas her facility file names in `within` (facility/schema-ships.js). It lies over the fixed
// areas: a point is hers when the fixed area holding it is one of those and she is near enough. She moves, so it is never a
// record of the SOT and never stored, and it is worked out at each question. Pure over what it is given.
//
// She has none while nobody measures where she is, and none while no owner is staffed: the area under hers answers then, as if
// she were not there. Her answer names her staffed owners only, for a flight is not given to an empty Position. Between two
// ships the nearer one has the point; at the same distance the first by id, as on the shared edge of two fixed areas.

const { haversineM } = require('../geo');

const M_PER_NM = 1852;

/**
 * @param {{ directory: { shipIds(): string[], shipAreaOf(ship): { radiusNm, owners, within }|null },
 *   shipPosition: (ship) => { lat, lon }|null, staffed: (positionId) => boolean }} d
 * @returns {{ over(zone: Area, point: { lat, lon }): null | { ship: string, positionIds: string[] } }} `zone` the fixed area
 *   that holds the point
 */
function createShipAreas({ directory, shipPosition, staffed }) {
  const ships = directory.shipIds().map(ship => ({ ship, area: directory.shipAreaOf(ship) })).filter(s => s.area !== null)
    .sort((a, b) => (a.ship < b.ship ? -1 : 1));

  /** How far `point` is from the ship, or null when that is not known. */
  function distanceNm(ship, point) {
    const at = shipPosition(ship);
    return Number.isFinite(at?.lat) && Number.isFinite(at?.lon) ? haversineM(at.lat, at.lon, point.lat, point.lon) / M_PER_NM : null;
  }

  return {
    over(zone, point) {
      let nearest = null;
      for (const { ship, area } of ships) {
        if (!area.within.includes(zone.airspaceId)) continue;
        const nm = distanceNm(ship, point);
        if (nm === null || nm > area.radiusNm || (nearest !== null && nm >= nearest.nm)) continue;
        const positionIds = area.owners.filter(staffed);
        if (positionIds.length > 0) nearest = { nm, ship, positionIds };
      }
      return nearest && { ship: nearest.ship, positionIds: nearest.positionIds };
    },
  };
}

module.exports = { createShipAreas };
