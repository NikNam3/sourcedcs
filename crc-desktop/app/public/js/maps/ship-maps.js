'use strict';

// Which radar maps a ship is drawn on (docs/adr/0231): the Approach map of the Facility that works her, and a Center map while the session holds a
// Position her airspace lies in. Two Positions held at once are two jobs: what one is told of her is not drawn on the other's map. Pure.

import { facilityOfPosition, positionsOfShip } from '../panels/efsp/facility-topology.js';

/**
 * @param {{ type, facility? }} map @param {{ id, picture: { area: { within: string[] }|null } }} look ship-reads.js shipNow
 * @param {{ id, owners?: string[] }[]} areas airspace-store.js @param {string[]} hats the Positions held
 */
export function isDrawnOn(map, look, areas, hats) {
  if (map.type === 'APPROACH') return positionsOfShip(look.id).some(p => facilityOfPosition(p) === map.facility);
  const within = look.picture.area?.within ?? [];
  return map.type === 'CENTER' && areas.some(a => within.includes(a.id) && (a.owners ?? []).some(p => hats.includes(p)));
}
