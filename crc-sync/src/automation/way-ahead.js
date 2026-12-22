'use strict';

// Where a flight's cleared route leads within the next 60 NM (docs/superpowers/specs/2026-12-22-center-overflights-design.md
// §4): the next Center on it, how far its airspace is, and the last fix before it, the place to hold. Pure: the route left
// (flight/cleared-path.js) and the owners of the next airspace (flight/receivers.js), put together.
// The strips' own offers look along the course instead (receivers.js crossFacilityRoutes); the route is what the flight will
// fly, also in a turn or on a heading. Past its last fix a flight flies straight on, and so does the way here.

const { bearingDeg, haversineM, projectPos } = require('../geo.js');
const { routeLeft, clearedPath } = require('../flight/cleared-path.js');
const { PROJECT_NM, STEP_NM, nextOwners } = require('../flight/receivers.js');
const { DIRECTIONS } = require('../flight/facts/lateral-args.js');

const M_PER_NM = 1852;
const NONE = Object.freeze({ next: null, boundaryNm: null, lastFix: null, minutesToLastFix: null, side: null });

/** The legs from `track` over `fixes`: `{ from, course, fromNm, toNm, fix }`, the last one open-ended. */
function legsOf(track, fixes, pointOf) {
  const legs = [];
  let from = track;
  let nm = 0;
  let course = track.courseDeg;
  for (const fix of fixes) {
    const to = pointOf(fix);
    if (!to) continue;
    course = bearingDeg(from.lat, from.lon, to.lat, to.lon);
    const toNm = nm + haversineM(from.lat, from.lon, to.lat, to.lon) / M_PER_NM;
    legs.push({ from, course, fromNm: nm, toNm, fix });
    from = to;
    nm = toNm;
  }
  return Number.isFinite(course) ? [...legs, { from, course, fromNm: nm, toNm: Infinity, fix: null }] : legs;
}

/** A point every NM along `legs`, with its `nm`, up to PROJECT_NM ahead. */
function* pointsOn(legs, altFt) {
  let i = 0;
  for (let nm = 0; nm <= PROJECT_NM && legs.length; nm += STEP_NM) {
    while (i < legs.length && legs[i].toNm < nm) i += 1;
    if (i === legs.length) return;
    const { from, course, fromNm } = legs[i];
    const [lat, lon] = projectPos(from.lat, from.lon, course, (nm - fromNm) * M_PER_NM);
    yield { lat, lon, altFt, nm };
  }
}

/** The side of its fix a flight coming in on `course` holds on (TBL 2-3-11 H: the holding direction from the fix). */
const sideFor = (course) => DIRECTIONS[Math.round((((course + 180) % 360) / 360) * DIRECTIONS.length) % DIRECTIONS.length];

/**
 * @param {{ track: { lat, lon, altFt, courseDeg, groundSpeedKt }, fixes: string[], pointOf: (name) => { lat, lon }|null,
 *   areas: { areaAt(point) }, fromFacility: string }} q
 * @returns {{ next: string|null, boundaryNm: number|null, lastFix: string|null, minutesToLastFix: number|null,
 *   side: string|null }} `next` the owner of the first airspace of another Facility, null with none or more than one (never a
 *   first match); `lastFix` the last fix before it, else the next one the flight meets; `side` the holding side there
 */
function wayAhead({ track, fixes, pointOf, areas, fromFacility }) {
  const legs = legsOf(track, fixes, pointOf);
  let last = null;
  function* watched() { for (const p of pointsOn(legs, track.altFt)) { last = p; yield p; } }
  const owners = nextOwners(watched(), fromFacility, areas);
  if (owners.length !== 1) return { ...NONE };
  const toFixes = legs.filter(l => l.fix !== null);
  const leg = toFixes.filter(l => l.toNm < last.nm).at(-1) ?? toFixes[0] ?? null;
  const way = { ...NONE, next: owners[0].to, boundaryNm: last.nm };
  if (!leg) return way;
  return { ...way, lastFix: leg.fix, side: sideFor(leg.course),
    minutesToLastFix: track.groundSpeedKt > 0 ? leg.toNm / track.groundSpeedKt * 60 : null };
}

/**
 * The fixes a flight is to fly once nothing holds it back: on a heading or in a hold those of its route still ahead, else
 * what it is flying now. A hold at the end of the route goes on from its fix.
 * @returns {string[]} [] when the strip names no way on
 */
function onward(facts, at, pointOf) {
  const { state, values } = facts.lateral;
  if (state !== 'HOLDING' && state !== 'VECTORED') return clearedPath(facts, at, pointOf).fixes;
  const left = routeLeft(values.route, at, pointOf);
  return left.length || state !== 'HOLDING' ? left : [values.hold.fix];
}

/** Where the way ahead is looked at from: a hold's fix, inbound as it is held, wherever in the hold the flight is; else the
 *  flight itself. */
function vantage(facts, track, rest, pointOf) {
  const { state, values: { route, hold } } = facts.lateral;
  const fix = state === 'HOLDING' ? pointOf(hold.fix) : null;
  if (!fix) return { track, fixes: rest };
  const courseDeg = hold.dir === null ? track.courseDeg : (DIRECTIONS.indexOf(hold.dir) * 360 / DIRECTIONS.length + 180) % 360;
  return { track: { ...track, lat: fix.lat, lon: fix.lon, courseDeg }, fixes: routeLeft(route, fix, pointOf) };
}

/**
 * wayAhead of a flight by its strip, and `rest`, its onward fixes from where it is.
 * @param {{ facts, track, pointOf, areas, fromFacility }} q
 */
function wayOf({ facts, track, pointOf, areas, fromFacility }) {
  const rest = onward(facts, track, pointOf);
  return { ...wayAhead({ ...vantage(facts, track, rest, pointOf), pointOf, areas, fromFacility }), rest };
}

module.exports = { wayAhead, onward, wayOf };
