'use strict';

// What a strip tells the aircraft: where to fly, how high and how fast, read from the flight's facts (vertical, lateral,
// speed). The one reader of that: the airspace probe, the automatic Center and the simulated pilots ask here. Pure, and
// without a memory: which fixes of the route are still ahead follows from the aircraft's place alone.

const { haversineM, bearingDeg, EARTH_RADIUS_M } = require('../geo.js');

const M_PER_NM = 1852;
const RAD = Math.PI / 180;
/** A fix this near counts as passed: about where a jet starts the turn onto its next leg. */
const PASSED_NM = 1.5;
/** After a DIRECT's fix the flight is on its way back to the route while it is this near that leg. */
const JOINING_NM = 4;

const nmBetween = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / M_PER_NM;

/** Where `at` is against the great-circle leg `a`-`b`: `offNm` from its nearest point, and whether it is before `a` or
 *  after `b`. */
function fromLeg(at, a, b) {
  const d = haversineM(a.lat, a.lon, at.lat, at.lon) / EARTH_RADIUS_M;
  const angle = (bearingDeg(a.lat, a.lon, at.lat, at.lon) - bearingDeg(a.lat, a.lon, b.lat, b.lon)) * RAD;
  if (Math.cos(angle) <= 0) return { offNm: nmBetween(at, a), before: true, after: false };
  const across = Math.asin(Math.sin(d) * Math.sin(angle));
  const along = Math.acos(Math.min(1, Math.cos(d) / Math.cos(across)));
  const length = haversineM(a.lat, a.lon, b.lat, b.lon) / EARTH_RADIUS_M;
  if (along >= length) return { offNm: nmBetween(at, b), before: false, after: true };
  return { offNm: Math.abs(across) * EARTH_RADIUS_M / M_PER_NM, before: false, after: false };
}

/** The assigned altitude in feet: the one altitude, else the top of a block; null with none. */
function assignedAltFt(facts) {
  const v = facts?.vertical?.values ?? {};
  if (Number.isInteger(v.alt)) return v.alt * 100;
  return Number.isInteger(v.hi) ? v.hi * 100 : null;
}

/** The fix of a DIRECT off the route, else null. */
const directFix = (facts) => (facts?.lateral?.state === 'DIRECT' ? facts.lateral.values.fix : null);

/**
 * The fixes of `route` still ahead of `at`. The far end of the nearest leg is next (of two legs as near, the later one:
 * the flight is rounding their corner); before the first leg it is the first fix; a fix within PASSED_NM is passed.
 * @param {string[]} route fixes and airways; an airway, and a name with no known place, is left out
 * @param {{ lat, lon }} at
 * @param {(name: string) => { lat, lon }|null} pointOf
 * @returns {string[]}
 */
function routeLeft(route, at, pointOf) {
  const known = (route ?? []).map(name => ({ name, p: pointOf(name) })).filter(x => x.p);
  let next = 0;
  let nearest = Infinity;
  for (let i = 0; i + 1 < known.length; i++) {
    const leg = fromLeg(at, known[i].p, known[i + 1].p);
    if (leg.offNm > nearest + 0.01) continue;
    nearest = leg.offNm;
    if (leg.before && i === 0) next = 0;
    else next = leg.after ? i + 2 : i + 1;
  }
  while (next < known.length && nmBetween(at, known[next].p) <= PASSED_NM) next += 1;
  return known.slice(next).map(x => x.name);
}

/** DIRECT to a fix off the route: that fix, then the route from there on. */
function directLeft(fix, route, at, pointOf) {
  const p = pointOf(fix);
  if (!p) return routeLeft(route, at, pointOf);
  const rest = routeLeft(route, p, pointOf);
  const leg = rest.length ? fromLeg(at, p, pointOf(rest[0])) : null;
  const passed = nmBetween(at, p) <= PASSED_NM || (leg !== null && !leg.before && !leg.after && leg.offNm <= JOINING_NM);
  return passed ? rest : [fix, ...rest];
}

/**
 * @param {object} facts the flight's facts (a missing one says nothing)
 * @param {{ lat, lon }} at the aircraft
 * @param {(name: string) => { lat, lon }|null} pointOf
 * @returns {{ headingMag: number|null, fixes: string[], hold: object|null, altFt: number|null, kt: number|null }} a heading
 *   (VECTORED), else a hold (lateral-args.js holdOf's value) with its fix, else the fixes in order; none of them: nothing
 *   says where to go. `altFt` and `kt` null: not assigned
 */
function clearedPath(facts, at, pointOf) {
  const lateral = facts?.lateral;
  const v = lateral?.values ?? {};
  const said = { headingMag: null, fixes: [], hold: null, altFt: assignedAltFt(facts), kt: facts?.speed?.values?.kt ?? null };
  if (lateral?.state === 'VECTORED') return { ...said, headingMag: Number.isInteger(v.heading) ? v.heading : null };
  if (lateral?.state === 'HOLDING') return { ...said, hold: v.hold, fixes: [v.hold.fix] };
  const direct = directFix(facts);
  return { ...said, fixes: direct ? directLeft(direct, v.route, at, pointOf) : routeLeft(v.route, at, pointOf) };
}

/**
 * The fixes a flight is to fly once nothing holds it back: on a heading or in a hold those of its route still ahead, else
 * what it is flying now. A hold at the end of the route goes on from its fix.
 * @returns {string[]} [] when the strip names no way on
 */
function onwardFixes(facts, at, pointOf) {
  const { state, values } = facts.lateral;
  if (state !== 'HOLDING' && state !== 'VECTORED') return clearedPath(facts, at, pointOf).fixes;
  const left = routeLeft(values.route, at, pointOf);
  return left.length || state !== 'HOLDING' ? left : [values.hold.fix];
}

module.exports = { PASSED_NM, assignedAltFt, directFix, routeLeft, clearedPath, onwardFixes };
