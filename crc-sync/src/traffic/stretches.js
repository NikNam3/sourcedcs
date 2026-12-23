'use strict';

// Whose airspace a way leads through, in order: what the drawing of a route and the timing of the flights read. Pure.

const { pointsAlong } = require('../flight/along.js');

const STEP_NM = 4;
const EXACT_NM = 0.5; // a border is found to this

const NOBODY = Object.freeze({ facilityId: null, ownerPositionIds: Object.freeze([]) });
const isSame = (a, b) => a.facilityId === b.facilityId && a.ownerPositionIds.join() === b.ownerPositionIds.join();

/**
 * One stretch after the other, each once the way has left it, so whoever has seen enough stops the walk.
 * @param {object[]} legs flight/along.js legsOver
 * @param {number} altFt
 * @param {(point) => Array<{ facilityId, ownerPositionIds }>} ownersAt lookupsFor.areas.areaAt. Two Facilities share no
 *   airspace at cruise; where they did, the way would count as the first one's
 * @param {number} maxNm
 * @param {number} [stepNm] how far apart the way is looked at; a border between two looks is then found to EXACT_NM
 * @returns {Generator<{ facilityId: string|null, ownerPositionIds: string[], fromNm, toNm }>} one per owner, without a gap;
 *   `facilityId` null and no owners outside the Centers' airspace
 */
function* stretches(legs, altFt, ownersAt, maxNm, stepNm = STEP_NM) {
  const ownerAt = ({ lat, lon }) => ownersAt({ lat, lon, altFt })[0] ?? NOBODY;
  const ownerNmAlong = (nm) => ownerAt(pointsAlong(legs, 1, nm, nm).next().value);
  let now = null;
  for (const point of pointsAlong(legs, stepNm, maxNm)) {
    const here = ownerAt(point);
    now ??= { ...here, fromNm: point.nm, toNm: point.nm };
    while (!isSame(now, here)) {
      let [lo, hi, next] = [now.toNm, point.nm, here];
      while (hi - lo > EXACT_NM) {
        const middle = (lo + hi) / 2;
        const owner = ownerNmAlong(middle);
        if (isSame(owner, now)) lo = middle; else [hi, next] = [middle, owner];
      }
      yield { ...now, toNm: hi };
      now = { ...next, fromNm: hi, toNm: hi };
    }
    now.toNm = point.nm;
  }
  if (now) yield now;
}

/** The same way by Facility: stretches one after the other in one Facility are one; `ownerPositionIds` all of theirs. */
function byFacility(list) {
  const out = [];
  for (const s of list) {
    const last = out.at(-1);
    if (last && last.facilityId === s.facilityId) {
      last.toNm = s.toNm;
      last.ownerPositionIds = [...new Set([...last.ownerPositionIds, ...s.ownerPositionIds])];
    } else out.push({ facilityId: s.facilityId, ownerPositionIds: [...s.ownerPositionIds], fromNm: s.fromNm, toNm: s.toNm });
  }
  return out;
}

module.exports = { stretches, byFacility };
