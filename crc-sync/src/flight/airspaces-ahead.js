'use strict';

// Every airspace a flight's way passes, in order (docs/superpowers/specs/2026-12-26-center-lists-design.md §3), for the lists of who comes in
// and who goes out. One walk per flight, read by every session: when it comes into, or leaves, the airspace of any controller. The walk of the
// offers (automation/way-ahead.js) stops at the first airspace that is not the holder's, and its reach decides offers; the way and the heights
// are the same. Whose airspace a place is in is the slow question: asked every LOOK_NM, and every STEP_NM only where it changes. Pure.

const { pointsAlong } = require('./along.js');

const REACH_MIN = 20;      // how far ahead a list shows a flight (human)
const MOST_NM = 200;
const LOOK_NM = 5;
const STEP_NM = 1;
const NEAR_FIX_NM = 30;    // a fix further from the boundary does not name it
const DOWN_FT_PER_NM = 318; // three degrees: what an arrival nobody has cleared down yet is taken to do
const FIELD_FT = 3000;     // and how high it is over its field then
const SLOWEST_KT = 50;
/** No faster than this so many miles from landing (`local`; tests/lists-times.test.mjs measures it). */
const LANDING_KT = Object.freeze([[10, 150], [25, 210], [40, 280]]);

const nameOf = (met) => met.map(a => `${a.facilityId}:${a.ownerPositionIds.join(',')}`).join(';');

/** How far the walk goes: REACH_MIN at the present speed, 0 for a flight too slow to say anything of. */
const reachNm = (groundSpeedKt) => (groundSpeedKt >= SLOWEST_KT ? Math.min(MOST_NM, groundSpeedKt * REACH_MIN / 60) : 0);

/** `heightAt` of a flight that lands at the end of its way, `landNm` ahead. */
const downTo = (heightAt, landNm) => (nm) => Math.min(heightAt(nm), FIELD_FT + DOWN_FT_PER_NM * (landNm - nm));

/**
 * @param {{ legs: object[], heightAt: (nm: number) => number, areas: { areaAt(point) }, reachNm: number }} q
 * @returns {Array<{ nm: number, met: Array<{ facilityId: string, ownerPositionIds: string[] }> }>} the first at 0, each from where it begins; `met` [] outside every
 *   area
 */
function airspacesAhead({ legs, heightAt, areas, reachNm: reach }) {
  const metAt = (p) => { const met = areas.areaAt({ lat: p.lat, lon: p.lon, altFt: heightAt(p.nm) }) ?? []; return { nm: p.nm, met, name: nameOf(met) }; };
  const out = [];
  const add = (at) => { if (at.name !== out.at(-1)?.name) out.push(at); };
  let last = null;
  for (const p of pointsAlong(legs, LOOK_NM, reach)) {
    const at = metAt(p);
    if (last && at.name !== last.name) for (const between of pointsAlong(legs, STEP_NM, at.nm - STEP_NM, last.nm + STEP_NM)) add(metAt(between));
    add(at);
    last = at;
  }
  return out.map(({ nm, met }) => ({ nm, met }));
}

/** The first of `stretches` that is somebody's, by `isOwn(area)`; -1 with none. */
const firstOwn = (stretches, isOwn) => stretches.findIndex(({ met }) => met.some(isOwn));

/**
 * Where the way leaves the airspace `isOwn` holds, once it is in it: `{ nm, met }`, `met` whose comes then ([]: nobody's). A gap between two of its
 * own areas is no way out. Null while it never comes in, or stays in within reach.
 */
function exitOf(stretches, isOwn) {
  const from = firstOwn(stretches, isOwn);
  if (from < 0) return null;
  const later = stretches.slice(from + 1);
  const next = later.findIndex(({ met }) => met.length > 0 && !met.some(isOwn));
  const ends = next < 0 ? later.length : next;
  let gap = ends;
  while (gap > 0 && later[gap - 1].met.length === 0) gap -= 1;
  if (gap === later.length) return null;
  return { nm: later[gap].nm, met: next < 0 ? [] : later[next].met };
}

/** Where the way comes into the airspace `isOwn` holds: `{ nm, met }`, `nm` 0 inside it. Null: it does not, within reach. */
function entryOf(stretches, isOwn) {
  const at = firstOwn(stretches, isOwn);
  return at < 0 ? null : stretches[at];
}

/** The fix of the way nearest to the place `nm` along it, or null. */
function fixNear(legs, nm) {
  const near = legs.filter(l => l.to?.name && Math.abs(l.toNm - nm) <= NEAR_FIX_NM);
  return near.length ? near.reduce((a, b) => (Math.abs(b.toNm - nm) < Math.abs(a.toNm - nm) ? b : a)).to.name : null;
}

/** Minutes to fly `nm` at `kt`. */
const minutesTo = (nm, kt) => nm / kt * 60;

/** Minutes to land `nm` ahead: slower the nearer it is. */
function minutesToLand(nm, kt) {
  let minutes = 0;
  let from = 0;
  for (const [to, most] of [...LANDING_KT, [Infinity, Infinity]]) {
    if (nm <= from) break;
    minutes += minutesTo(Math.min(nm, to) - from, Math.min(kt, most));
    from = to;
  }
  return minutes;
}

module.exports = { SLOWEST_KT, reachNm, downTo, airspacesAhead, exitOf, entryOf, fixNear, minutesTo, minutesToLand };
