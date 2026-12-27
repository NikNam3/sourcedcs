'use strict';

// The escorts and the formation (state page machines S and F), as measured. Pure. WAITING (S3) is an order's and not told from a place.

const { planeAt } = require('../plane.js');
const { norm } = require('../../flight-runtime/nav.js');
const { SHIP } = require('../tuning.js');

/** @param {string|null} was @param {number|null} offNm how far she is from her station; null: she has none @returns {string|null} */
function stepEscort(was, offNm) {
  if (offNm === null) return null;
  return offNm <= (was === 'IN_STATION' ? SHIP.offStationNm : SHIP.inStationNm) ? 'IN_STATION' : 'MOVING';
}

/** @param {Array<string|null>} states every escort's, LOST ones too @returns {'FORMED'|'CHANGING'|null} null: nobody left, or one is unknown */
function formationOf(states) {
  const left = states.filter(s => s !== 'LOST');
  if (left.length === 0 || left.includes(null)) return null;
  return left.every(s => s === 'IN_STATION') ? 'FORMED' : 'CHANGING';
}

/** @returns {{ relativeDeg, nm }} a place seen from the carrier, right of her bow */
function placeFrom(guide, place) {
  const { x, y } = planeAt(guide).toXY(place);
  return { relativeDeg: norm(Math.atan2(x, y) * 180 / Math.PI - guide.headingDeg), nm: Math.hypot(x, y) };
}

module.exports = { stepEscort, formationOf, placeFrom };
