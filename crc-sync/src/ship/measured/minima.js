'use strict';

// How near two aircraft at one ship may come, and how low one may fly there, for the alerts (src/alerts/). Pure.
//   AtShip { ship, rangeNm, phase, isComing, leftAgoMin }   phase is measured/jet.js's; isComing: on its approach (recovery COMMENCED);
//                                                           leftAgoMin: minutes since it left her deck, null when it did not just now
// CV NATOPS 4.3 gives the minima inside 50 NM. Closer in, in the visual pattern, the pilots separate themselves (6.2).

const { SHIP } = require('../tuning.js');

const FEW_NM = 5;
const CLOSE_NM = 12;
const LOW_NM = 2; // local, as round an airport's runways (alerts/low-altitude-kind.js)

const justLeft = (a) => a.leftAgoMin !== null && a.leftAgoMin <= SHIP.jet.launchMin;
const isByEye = (a) => a.phase === 'PATTERN' || justLeft(a);

/** @returns {{ lateralNm, verticalFt }|'NONE'|null} NONE: never compared; null: not both hers, the usual minima */
function minimaOf(a, b) {
  if (!a || !b || a.ship !== b.ship) return null;
  const areBoth = (is) => is(a) && is(b);
  if ((isByEye(a) || isByEye(b)) && areBoth(x => x.rangeNm <= FEW_NM)) return 'NONE';
  const areClose = areBoth(x => x.rangeNm <= CLOSE_NM);
  const verticalFt = areClose ? 800 : 1000;
  if (areBoth(x => x.phase === 'FINAL' && x.rangeNm <= FEW_NM)) return { lateralNm: 1.5, verticalFt };
  return { lateralNm: areClose && areBoth(x => x.isComing) ? 2 : 3, verticalFt };
}

const isLowAllowed = (a) => a !== null && (['PATTERN', 'FINAL'].includes(a.phase) || a.rangeNm <= LOW_NM || justLeft(a));

module.exports = { minimaOf, isLowAllowed };
