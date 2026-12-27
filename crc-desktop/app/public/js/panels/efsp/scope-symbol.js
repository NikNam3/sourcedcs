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

/**
 * The one letter on the target itself, where there is no room for more: `C` for a sector, as an approach's scope shows a Center's aircraft; of two
 * letters (`KA`) the Facility's, or to who works at that Facility the Position's own.
 * @param {string} positionId @param {string[]} hats @returns {string|null}
 */
export function targetLetterOf(positionId, hats) {
  const facility = facilityOfPosition(positionId);
  if (combinesNeighbours(facility)) return 'C';
  const letters = getEfspPositionLetter(positionId);
  return letters && (hats.some(h => facilityOfPosition(h) === facility) ? letters.at(-1) : letters[0]);
}
