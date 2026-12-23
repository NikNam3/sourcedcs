'use strict';

// Whose airspace a way leads through, in order: what the drawing of a route and the timing of the flights read. Pure.

const { pointsAlong } = require('../flight/along.js');

const STEP_NM = 4;

/**
 * One stretch after the other, each once the way has left it, so whoever has seen enough stops the walk.
 * @param {object[]} legs flight/along.js legsOver
 * @param {number} altFt
 * @param {(point) => Array<{ facilityId, ownerPositionIds }>} ownersAt lookupsFor.areas.areaAt. Two Facilities share no
 *   airspace at cruise; where they did, the way would count as the first one's
 * @param {number} maxNm
 * @param {number} [stepNm] how far apart the way is looked at
 * @returns {Generator<{ facilityId: string|null, ownerPositionIds: string[], fromNm, toNm }>} without a gap; `facilityId` null
 *   outside the Centers' airspace
 */
function* stretches(legs, altFt, ownersAt, maxNm, stepNm = STEP_NM) {
  let now = null;
  for (const { lat, lon, nm } of pointsAlong(legs, stepNm, maxNm)) {
    const { facilityId = null, ownerPositionIds = [] } = ownersAt({ lat, lon, altFt })[0] ?? {};
    if (now) now.toNm = nm;
    if (now?.facilityId === facilityId) continue;
    if (now) yield now;
    now = { facilityId, ownerPositionIds, fromNm: nm, toNm: nm };
  }
  if (now) yield now;
}

module.exports = { stretches };
