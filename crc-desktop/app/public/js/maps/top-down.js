'use strict';

// Which map a held flight is worked on (docs/adr/0210), top down: its Position's own map; while that one cannot be seen, the next higher
// map that can: the airfield's Ground map, its approach control's Approach map, the Center map. Never a lower one. The map of the
// highest Position held always stays open, so there is one for every flight. At a ship nothing is above her own maps: no Center covers her
// Positions (docs/adr/0231), and none has to stay: her flights are on her panels too. Pure.

import { facilityOfPosition, worksShips } from '../panels/efsp/facility-topology.js';
import { isRadarType, rankOf } from './map-types.js';
import { once, opensMap, workedAt } from './position-maps.js';
import { sameMap } from './saved-maps.js';

/** A Position's own map: the first it works on, one for each of its airfields. */
export function homeMaps(positionId) { const maps = workedAt(positionId); return maps.filter(m => m.type === maps[0].type); }

/** Is the map above the Position's own: of a higher type, and for the same Facility where a type has one map for each? */
function isAbove(map, positionId) {
  const [home] = homeMaps(positionId);
  return !!home && !worksShips(facilityOfPosition(positionId)) && rankOf(home.type) > 0 && rankOf(map.type) > rankOf(home.type) && (!map.facility || map.facility === facilityOfPosition(positionId));
}

const worksOnPanels = (positionId) => !opensMap(positionId) || worksShips(facilityOfPosition(positionId));

/** The maps that stay open: those of the held Positions no other held Position's map is above, but for a Position that works on panels, as all at a ship do. */
export const highestMaps = (positions) => once(positions.filter(p => !worksOnPanels(p) && !positions.some(q => homeMaps(q).some(m => isAbove(m, p)))).flatMap(homeMaps));

/**
 * What a map is to the flights of a Position this controller works.
 * @param {string} positionId @param {{ type, field?, facility? }} map @param {object[]} visible the maps that can be seen
 * @returns {'OWN'|'TAKEN'|'ASIDE'} its own map; the one that has taken them over; one they are not worked on
 */
export function placeOf(positionId, map, visible) {
  const homes = homeMaps(positionId);
  if (homes.some(h => sameMap(h, map))) return 'OWN';
  if (!isAbove(map, positionId) || homes.every(h => visible.some(v => sameMap(v, h)))) return 'ASIDE';
  return visible.some(v => isAbove(v, positionId) && rankOf(v.type) < rankOf(map.type)) ? 'ASIDE' : 'TAKEN';
}

/** The maps of these Positions that `map` stands in for. */
export const takenOver = (map, visible, positions) => once(positions.filter(p => placeOf(p, map, visible) === 'TAKEN').flatMap(homeMaps)).filter(m => !visible.some(v => sameMap(v, m)));

/**
 * placeOf() for one map as it stands now, asked for every contact: a Position is looked up once. Only a Center or Approach map tells the
 * controller's own Positions apart; on the others every flight they hold is at home.
 * @param {{ type, field?, facility? }} map @param {object[]} visible @returns {(positionId: string) => 'OWN'|'TAKEN'|'ASIDE'}
 */
export function standpointOf(map, visible) {
  if (!isRadarType(map.type)) return () => 'OWN';
  const known = new Map();
  return (positionId) => {
    if (!known.has(positionId)) known.set(positionId, placeOf(positionId, map, visible));
    return known.get(positionId);
  };
}
