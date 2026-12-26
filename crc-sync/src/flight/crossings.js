'use strict';

// Crossing restrictions as the aircraft meets them (4-5-7 c, d; AIM 4-4-10): the altitude to fly until the next one, how
// steeply, and whether it can be done. `crossing` is cleared-path.js's { fix, altFt, mode }, in the order they are flown.
// The descent or climb to a crossing is at the pilot's discretion (4-5-7 d): it begins at once. Pure.

const { haversineM } = require('../geo.js');

const M_PER_NM = 1852;
const STEP_FT = 500; // the climb gets slower with height

const isBinding = (levelFt, { altFt, mode }) =>
  (levelFt < altFt && mode !== 'AT_OR_BELOW') || (levelFt > altFt && mode !== 'AT_OR_ABOVE');

/** `altFt` as the crossing leaves it. */
function within(altFt, crossing) {
  if (crossing.mode === 'AT') return crossing.altFt;
  return crossing.mode === 'AT_OR_ABOVE' ? Math.max(altFt, crossing.altFt) : Math.min(altFt, crossing.altFt);
}

/** The altitude to fly to now: the assigned one as every crossing ahead, the last first, leaves it. */
const wantedAltFt = (assignedFt, crossings) => crossings.reduceRight(within, assignedFt);

/** The rate in ft/min that makes the crossing over `nm`; 0 when it is met as it is. */
function neededFtMin(levelFt, crossing, nm, groundKt) {
  if (!isBinding(levelFt, crossing)) return 0;
  return nm > 0 ? Math.abs(crossing.altFt - levelFt) / (nm / groundKt * 60) : Infinity;
}

/** @param {{ upFtPerS(levelFt): number, mostDownFtMin: number }} rates what the aircraft can do (traffic/fly.js) */
function isReachable(levelFt, crossing, nm, groundKt, rates) {
  const needed = neededFtMin(levelFt, crossing, nm, groundKt);
  if (needed === 0 || levelFt > crossing.altFt) return needed <= rates.mostDownFtMin;
  let seconds = 0;
  for (let ft = levelFt; ft < crossing.altFt; ft += STEP_FT) seconds += Math.min(STEP_FT, crossing.altFt - ft) / rates.upFtPerS(ft);
  return seconds <= nm / groundKt * 3600;
}

/** NM from `at` to `fix` over the `fixes` before it, null when it is not one of them. */
function nmAlong(at, fixes, fix, pointOf) {
  let nm = 0;
  let from = at;
  for (const name of fixes) {
    const to = pointOf(name);
    nm += haversineM(from.lat, from.lon, to.lat, to.lon) / M_PER_NM;
    if (name === fix) return nm;
    from = to;
  }
  return null;
}

module.exports = { wantedAltFt, neededFtMin, isReachable, nmAlong };
