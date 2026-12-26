'use strict';

// What a scope draws for a Position (crc-sync docs/adr/0088, 0198): the facility file's letters. A sector's are its number
// (`15L`), which says enough only to who works that Center and no other; everybody else is shown its whole Position id
// (`LTAA15L`), which has the Center's code in front and is one sector's across all of them.

import { getEfspPositionLetter } from './efsp-state.js';
import { combinesNeighbours, facilityOfPosition } from './facility-topology.js';

/** @param {string} positionId @param {string[]} hats the Positions this controller works @returns {string|null} */
export function scopeSymbolOf(positionId, hats) {
  const letters = getEfspPositionLetter(positionId);
  const center = facilityOfPosition(positionId);
  if (!combinesNeighbours(center)) return letters;
  const worked = new Set(hats.map(facilityOfPosition).filter(f => combinesNeighbours(f)));
  return worked.size === 1 && worked.has(center) ? letters : positionId;
}
