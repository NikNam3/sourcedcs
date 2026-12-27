'use strict';

// What a strip tells the aircraft: where to fly, how high and how fast, read from the flight's facts (vertical, lateral,
// speed, and the limit of the clearance). The one reader of that: the airspace probe, the automatic Center and the simulated pilots ask here. Pure.
//
// Which fixes are still ahead no strip says, and the aircraft's place alone cannot tell (is a flight beyond its last fix, or
// not there yet?). So a simulated aircraft remembers what it has flown over, and whoever asks here passes it in:
//   Flown { version, behind, fix }
//     version  the lateral fact's version it belongs to
//     behind   the beginning of the cleared route that lies behind the aircraft, as the route says it
//     fix      true once a DIRECT's fix off the route is flown over
// `flownOn` is the only writer; it runs with every step an aircraft flies and is kept with the aircraft (src/traffic/fleet.js,
// shown on its track as `flown`). A new clearance starts it anew: a route or a direct with a fix behind turns back to it. Only
// a route that begins with all that is behind goes on: own navigation resumed, a route's end amended, a heading, a hold.
// A Flown of an older version than the strip is read as that clearance leaves it, so a reader need not wait for the next step.
//   on its route     a fix is behind once the aircraft was within PASSED_NM of it
//   on a heading     also once it is nearer to the fix after it than the fix itself is; the last fix once abeam
//   holding          what comes before the hold's fix; the fix is ahead as long as it holds
//   at a limit it holds at (clearance-limit.js)  the limit and what comes after it are ahead until it is cleared on
//   direct or a hold off the route: the route goes on from there with the first fix that is not abeam or behind

const { haversineM, bearingDeg } = require('../geo.js');
const { holdLimitOf, limitHold } = require('./clearance-limit.js');

const M_PER_NM = 1852;
/** A fix this near counts as passed: about where a jet starts the turn onto its next leg. */
const PASSED_NM = 1.5;

const NOTHING_FLOWN = Object.freeze({ version: null, behind: Object.freeze([]), fix: false });

const nmBetween = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / M_PER_NM;
const course = (a, b) => bearingDeg(a.lat, a.lon, b.lat, b.lon);

const routeOf = (lateral) => lateral.values.route ?? [];

/** Is `at` abeam of `fix` or beyond it, along the leg flown from it, or to it at the route's end? */
function isBeyond(at, before, fix, after) {
  if (!before && !after) return false;
  const along = after ? course(fix, after) : course(before, fix);
  return Math.cos((course(fix, at) - along) * Math.PI / 180) >= 0;
}

/** `behind` and the known fixes of the route after it for as long as `isBehind(fix, before, after)` holds, places all three. */
function behindWhile(route, behind, pointOf, isBehind) {
  const known = route.map((name, i) => ({ i, p: pointOf(name) })).filter(f => f.p);
  const next = known.findIndex(f => f.i >= behind.length);
  if (next < 0) return behind;
  let k = next;
  while (k < known.length && isBehind(known[k].p, known[k - 1]?.p, known[k + 1]?.p)) k += 1;
  return k === next ? behind : route.slice(0, known[k - 1].i + 1);
}

/** What is behind on the route for a flight that comes from `place` off it. */
const behindFrom = (place, route, behind, pointOf) =>
  behindWhile(route, behind, pointOf, (fix, before, after) => isBeyond(place, before, fix, after));

/** `flown` under the lateral clearance as it is now (see the head). */
function flownUnder(lateral, flown, pointOf) {
  const { instruction, hold } = lateral.values;
  const route = routeOf(lateral);
  const was = flown ?? NOTHING_FLOWN;
  const version = lateral.version ?? null;
  if (was.version === version && lateral.state !== 'HOLDING') return was;
  const toldDirect = lateral.state === 'ROUTE' && instruction?.kind === 'direct';
  const behind = !toldDirect && was.behind.every((name, i) => name === route[i]) ? was.behind : [];
  if (lateral.state !== 'HOLDING') return { version, behind, fix: false };
  if (route.includes(hold.fix)) return { version, behind: route.slice(0, route.indexOf(hold.fix)), fix: false };
  const place = pointOf(hold.fix);
  return { version, behind: place ? behindFrom(place, route, behind, pointOf) : behind, fix: false };
}

/** Where a DIRECT off the route still leads, or null. */
const directAhead = (lateral, now, pointOf) => (lateral.state === 'DIRECT' && !now.fix ? pointOf(lateral.values.fix) : null);

const namesLeft = (route, behind, pointOf) => route.slice(behind.length).filter(name => pointOf(name));

/**
 * What the aircraft has flown over, now that it is at `at`.
 * @param {object} facts the flight's facts
 * @param {object|null} flown the Flown so far, null for none
 * @param {{ lat, lon }} at the aircraft
 * @param {(name: string) => { lat, lon }|null} pointOf
 * @param {boolean} [isToLand] clearance-limit.js holdLimitOf's
 * @returns {object} a Flown
 */
function flownOn(facts, flown, at, pointOf, isToLand = false) {
  const lateral = facts?.lateral;
  if (!lateral) return flown ?? NOTHING_FLOWN;
  const now = flownUnder(lateral, flown, pointOf);
  if (lateral.state === 'HOLDING') return now;
  const route = routeOf(lateral);
  const limit = holdLimitOf(facts, pointOf, isToLand);
  const most = limit === null ? route.length : Math.max(now.behind.length, route.indexOf(limit));
  const upToLimit = (behind) => (behind.length > most ? route.slice(0, most) : behind);
  const isOver = (fix) => nmBetween(at, fix) <= PASSED_NM;
  const direct = directAhead(lateral, now, pointOf);
  if (direct) return isOver(direct) ? { ...now, behind: upToLimit(behindFrom(direct, route, now.behind, pointOf)), fix: true } : now;
  const isLeftAside = (fix, before, after) => (after ? nmBetween(at, after) < nmBetween(fix, after) : isBeyond(at, before, fix));
  const behind = upToLimit(behindWhile(route, now.behind, pointOf,
    (fix, before, after) => isOver(fix) || (lateral.state === 'VECTORED' && isLeftAside(fix, before, after))));
  return behind.length === now.behind.length ? now : { ...now, behind };
}

/** The assigned altitude in feet: the one altitude, else the top of a block; null with none. */
function assignedAltFt(facts) {
  const v = facts?.vertical?.values ?? {};
  if (Number.isInteger(v.alt)) return v.alt * 100;
  return Number.isInteger(v.hi) ? v.hi * 100 : null;
}

/** The fix of a DIRECT off the route, else null. */
const directFix = (facts) => (facts?.lateral?.state === 'DIRECT' ? facts.lateral.values.fix : null);

/** The fixes ahead on the route or a DIRECT, in order: known ones only, airways left out. */
function fixesAhead(lateral, flown, pointOf) {
  const route = routeOf(lateral);
  const now = flownUnder(lateral, flown, pointOf);
  const direct = directAhead(lateral, now, pointOf);
  if (!direct) return namesLeft(route, now.behind, pointOf);
  return [lateral.values.fix, ...namesLeft(route, behindFrom(direct, route, now.behind, pointOf), pointOf)];
}

/** Where the clearance ends short of the route's end: the fixes up to there, and the hold once only the limit is left. */
function endedAt(limit, lateral, fixes, pointOf) {
  if (limit === null) return { fixes, hold: null };
  const direct = lateral.state === 'DIRECT' && fixes[0] === lateral.values.fix ? [fixes[0]] : [];
  const left = fixes.includes(limit) ? fixes.slice(0, fixes.indexOf(limit) + 1) : [...direct, limit];
  return { fixes: left, hold: left.length === 1 ? limitHold(routeOf(lateral), limit, pointOf) : null };
}

/** The fix the aircraft counts as over but has not reached: `flown` puts it behind PASSED_NM early, for the turn. Or null. */
function fixUnder(lateral, flown, at, next, pointOf) {
  const { behind, fix } = flownUnder(lateral, flown, pointOf);
  const name = fix ? lateral.values.fix : behind.at(-1);
  const place = name === undefined ? null : pointOf(name);
  if (!place || nmBetween(at, place) > PASSED_NM) return null;
  const before = behind.slice(0, -1).findLast(pointOf);
  return isBeyond(at, before ? pointOf(before) : null, place, next ? pointOf(next) : null) ? null : name;
}

/** The crossing restrictions still to be met, in the order they are flown (4-5-7). */
function crossingsAhead(facts, flown, fixes, at, pointOf) {
  const { lateral, vertical } = facts;
  const given = vertical?.values.crossings ?? [];
  if (!given.length) return [];
  const under = at && lateral.state !== 'HOLDING' ? fixUnder(lateral, flown, at, fixes[0], pointOf) : null;
  return [...new Set([under, ...fixes])].map(name => given.find(c => c.fix === name)).filter(Boolean)
    .map(({ fix, alt, mode }) => ({ fix, altFt: alt * 100, mode }));
}

/**
 * @param {object} facts the flight's facts (a missing one says nothing)
 * @param {object|null} flown what the aircraft has flown over (the head)
 * @param {(name: string) => { lat, lon }|null} pointOf
 * @param {{ lat, lon }|null} [at] the aircraft: with it a crossing counts until it is over the fix, not only until it turns there
 * @param {boolean} [isToLand] clearance-limit.js holdLimitOf's
 * @returns {{ headingMag: number|null, fixes: string[], hold: object|null, altFt: number|null,
 *   kt: number|null, mach: number|null, crossings: { fix, altFt, mode }[] }} a heading
 *   (VECTORED), else a hold (lateral-args.js holdOf's value) with its fix, else the fixes in order; none of them: nothing
 *   says where to go. `crossings` (crossings.js) are those at the fixes ahead, none on a heading. `altFt`, `kt` (indicated) and `mach` null: not assigned
 */
function clearedPath(facts, flown, pointOf, at = null, isToLand = false) {
  const lateral = facts?.lateral;
  const said = { headingMag: null, fixes: [], hold: null, altFt: assignedAltFt(facts),
    kt: facts?.speed?.values?.kt ?? null, mach: facts?.speed?.values?.mach ?? null, crossings: [] };
  if (!lateral) return said;
  const { heading, hold } = lateral.values;
  if (lateral.state === 'VECTORED') return { ...said, headingMag: Number.isInteger(heading) ? heading : null };
  const way = lateral.state === 'HOLDING' ? { fixes: [hold.fix], hold }
    : endedAt(holdLimitOf(facts, pointOf, isToLand), lateral, fixesAhead(lateral, flown, pointOf), pointOf);
  return { ...said, ...way, crossings: crossingsAhead(facts, flown, way.fixes, at, pointOf) };
}

/**
 * The fixes a flight is to fly once nothing holds it back: on a heading or in a hold those of its route still ahead, else
 * what it is flying now, a limit no end of it. A hold at the end of the route goes on from its fix.
 * @returns {string[]} [] when the strip names no way on
 */
function onwardFixes(facts, flown, pointOf) {
  const { lateral } = facts;
  const ahead = fixesAhead(lateral, flown, pointOf);
  return ahead.length || lateral.state !== 'HOLDING' ? ahead : [lateral.values.hold.fix];
}

module.exports = { PASSED_NM, NOTHING_FLOWN, flownOn, assignedAltFt, directFix, clearedPath, onwardFixes };
