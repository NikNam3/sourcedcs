'use strict';

// Where a flight's cleared route leads within the next 60 NM (docs/superpowers/specs/2026-12-22-center-overflights-design.md
// §4): the next Center on it, how far its airspace is, and the last fix before it, the place to hold. Pure: the route left
// (flight/cleared-path.js), walked (flight/along.js) to the owners of the next airspace (flight/receivers.js).
// The strips' own offers look along the course instead (receivers.js crossFacilityRoutes); the route is what the flight will
// fly, also in a turn or on a heading. Past its last fix a flight flies straight on, and so does the way here.

const { legsOver, pointsAlong } = require('../flight/along.js');
const { routeLeft, onwardFixes } = require('../flight/cleared-path.js');
const { PROJECT_NM, STEP_NM, nextOwners } = require('../flight/receivers.js');
const { DIRECTIONS } = require('../flight/facts/lateral-args.js');

const NONE = Object.freeze({ next: null, boundaryNm: null, lastFix: null, minutesToLastFix: null, side: null });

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
  const over = fixes.map(name => ({ name, ...pointOf(name) })).filter(p => Number.isFinite(p.lat));
  const legs = legsOver(track, over, track.courseDeg);
  let last = null;
  function* watched() { for (const p of pointsAlong(legs, STEP_NM, PROJECT_NM)) { last = p; yield { ...p, altFt: track.altFt }; } }
  const owners = nextOwners(watched(), fromFacility, areas);
  if (owners.length !== 1) return { ...NONE };
  const toFixes = legs.filter(l => l.to !== null);
  const leg = toFixes.filter(l => l.toNm < last.nm).at(-1) ?? toFixes[0] ?? null;
  const way = { ...NONE, next: owners[0].to, boundaryNm: last.nm };
  if (!leg) return way;
  return { ...way, lastFix: leg.to.name, side: sideFor(leg.courseDeg),
    minutesToLastFix: track.groundSpeedKt > 0 ? leg.toNm / track.groundSpeedKt * 60 : null };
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
  const rest = onwardFixes(facts, track, pointOf);
  return { ...wayAhead({ ...vantage(facts, track, rest, pointOf), pointOf, areas, fromFacility }), rest };
}

module.exports = { wayAhead, wayOf };
