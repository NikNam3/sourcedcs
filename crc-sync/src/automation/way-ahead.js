'use strict';

// Where a flight's cleared route leads within the next 60 NM (docs/superpowers/specs/2026-12-22-center-overflights-design.md
// §4): the next Center or sector on it, how far its airspace is, and the last fix before it, the place to hold. Pure: the route left
// (flight/cleared-path.js), walked (flight/along.js) to the owners of the next airspace (flight/receivers.js).
// The strips' own offers look along the course instead (receivers.js crossFacilityRoutes); the route is what the flight will
// fly, also in a turn or on a heading. Past its last fix a flight flies straight on, and so does the way here.
// A Center has a flight up to 60 NM before its own airspace: whoever it came from is not ahead of it then. So the way counts
// from where it comes into the Center's own airspace (`isOwn`, lookups.js ownAreas); only one that never does (OWN_NM) counts from the flight.
// `back`: the way comes through that airspace also before it comes into the Center's own: a route that cuts a corner of the Center's.
// An arrival's way ends at its field (`endAt`): nobody behind it is asked.
// Whose airspace a place is in is the slow question: it is asked every LOOK_NM, and every STEP_NM only for where one begins and how far it
// goes. An airspace flown through for less than LOOK_NM is nobody's next: its Center would have the flight for a corner and give it
// straight back (S15L and S15U 2026-12-27, S14U and S16U 2026-12-28). Nor has a Center had it after such a corner of its own; only with
// nothing longer ahead does the corner count, looked for by the mile.

const { legsOver, pointsAlong } = require('../flight/along.js');
const { heightAhead } = require('../flight/height-ahead.js');
const { onwardFixes } = require('../flight/cleared-path.js');
const { PROJECT_NM, STEP_NM, nextOwners } = require('../flight/receivers.js');
const { clearedFtFrom } = require('../flight/read-subject.js');
const { DIRECTIONS } = require('../flight/facts/lateral-args.js');
const { bearingDeg, haversineM } = require('../geo.js');

const OWN_NM = 2 * PROJECT_NM;
const LOOK_NM = 5;

const NONE = Object.freeze({ next: null, boundaryNm: null, lastFix: null, minutesToLastFix: null, side: null, back: false });

/** The side of its fix a flight coming in on `course` holds on (TBL 2-3-11 H: the holding direction from the fix). */
const sideFor = (course) => DIRECTIONS[Math.round((((course + 180) % 360) / 360) * DIRECTIONS.length) % DIRECTIONS.length];

/** Whose airspace the way first comes into that is not its own, and where: `{ owners, nm, back }` (nextOwners's; `back` see the head), none within PROJECT_NM: null. */
function nextOn(legs, heightAt, isOwn, areas) {
  const at = (p) => ({ ...p, altFt: heightAt(p.nm) });
  const isIn = (holds) => (p) => (areas.areaAt(at(p)) ?? []).some(holds);
  const first = (points, holds, also = () => true) => { for (const p of points) if (isIn(holds)(p) && also(p)) return p; return null; };
  const beginsAt = (met, holds, fromNm) => (first(pointsAlong(legs, STEP_NM, met.nm, Math.max(fromNm, met.nm - LOOK_NM)), holds) ?? met).nm;
  const isLong = (nm, holds) => [...pointsAlong(legs, STEP_NM, nm + LOOK_NM, nm)].every(isIn(holds));
  const own = first(pointsAlong(legs, LOOK_NM, 0), isOwn)
    ?? first(pointsAlong(legs, LOOK_NM, OWN_NM), isOwn, (p) => isLong(beginsAt(p, isOwn, 0), isOwn)) ?? first(pointsAlong(legs, STEP_NM, OWN_NM), isOwn);
  const ownNm = own?.nm ?? 0;
  for (const met of pointsAlong(legs, LOOK_NM, PROJECT_NM, ownNm)) {
    const owners = nextOwners([at(met)], isOwn, areas);
    if (!owners.length) continue;
    const theirs = (a) => !isOwn(a) && a.ownerPositionIds.some(p => owners.some(o => o.to === p));
    const nm = beginsAt(met, theirs, ownNm);
    if (!isLong(nm, theirs)) continue;
    return { owners, nm, back: first(pointsAlong(legs, LOOK_NM, ownNm - LOOK_NM), theirs) !== null };
  }
  return null;
}

/** The legs over `fixes`, up to `endAt` with one, and how high the flight is along them. */
function legsAndHeights({ track, fixes, pointOf, clearedFt = null, endAt = null }) {
  const over = fixes.map(name => ({ name, ...pointOf(name) })).filter(p => Number.isFinite(p.lat));
  const whole = legsOver(track, endAt ? [...over, endAt] : over, track.courseDeg);
  return { legs: endAt ? whole.slice(0, -1) : whole, heightAt: heightAhead({ ...track, clearedFt }) };
}

/**
 * @param {{ track: { lat, lon, altFt, courseDeg, groundSpeedKt }, fixes: string[], pointOf: (name) => { lat, lon }|null,
 *   areas: { areaAt(point) }, isOwn: (area) => boolean, clearedFt: number|null, endAt: { lat, lon }|null }} q
 * @returns {{ next: string|null, boundaryNm: number|null, lastFix: string|null, minutesToLastFix: number|null,
 *   side: string|null, back: boolean }} `next` the owner of the first airspace that is not its own, null with none or more than one (never a
 *   first match); `lastFix` the last fix before it, else the next one the flight meets; `side` the holding side there
 */
function wayAhead({ track, fixes, pointOf, areas, isOwn, clearedFt = null, endAt = null }) {
  const { legs, heightAt } = legsAndHeights({ track, fixes, pointOf, clearedFt, endAt });
  const found = nextOn(legs, heightAt, isOwn, areas);
  if (found?.owners.length !== 1) return { ...NONE };
  const { owners: [{ to: next }], nm, back } = found;
  const toFixes = legs.filter(l => l.to?.name);
  const leg = toFixes.filter(l => l.toNm < nm).at(-1) ?? toFixes[0] ?? null;
  const way = { ...NONE, next, boundaryNm: nm, back };
  if (!leg) return way;
  return { ...way, lastFix: leg.to.name, side: sideFor(leg.courseDeg),
    minutesToLastFix: track.groundSpeedKt > 0 ? leg.toNm / track.groundSpeedKt * 60 : null };
}

/** Where the way ahead is looked at from: a hold's fix, inbound as it is held, wherever in the hold the flight is; else the
 *  flight itself. */
function vantage(facts, track, rest, pointOf) {
  const { state, values: { hold } } = facts.lateral;
  const fix = state === 'HOLDING' ? pointOf(hold.fix) : null;
  if (!fix) return { track, fixes: rest };
  const courseDeg = hold.dir === null ? track.courseDeg : (DIRECTIONS.indexOf(hold.dir) * 360 / DIRECTIONS.length + 180) % 360;
  return { track: { ...track, lat: fix.lat, lon: fix.lon, courseDeg }, fixes: rest[0] === hold.fix ? rest.slice(1) : rest };
}

/** How far beside the leg from `a` to `b` a place is, and how much of the leg lies behind it (0 to 1 on it). */
function besideLeg(at, a, b) {
  const legM = haversineM(a.lat, a.lon, b.lat, b.lon);
  const outM = haversineM(a.lat, a.lon, at.lat, at.lon);
  const off = (bearingDeg(a.lat, a.lon, at.lat, at.lon) - bearingDeg(a.lat, a.lon, b.lat, b.lon)) * Math.PI / 180;
  const part = legM > 0 ? (outM * Math.cos(off)) / legM : 1;
  const over = part <= 0 ? outM : part >= 1 ? haversineM(b.lat, b.lon, at.lat, at.lon) : Math.abs(outM * Math.sin(off));
  return { offM: over, part };
}

/** The route's fixes a DCS aircraft has not passed: nobody remembers what it flew over, so those behind the leg it is nearest to are. */
function fromNearestLeg(at, names, pointOf) {
  let best = { offM: Infinity, left: names };
  for (let i = 1; i < names.length; i += 1) {
    const { offM, part } = besideLeg(at, pointOf(names[i - 1]), pointOf(names[i]));
    if (offM < best.offM) best = { offM, left: names.slice(part <= 0 ? i - 1 : part >= 1 ? i + 1 : i) };
  }
  return best.left;
}

/**
 * The fixes still ahead by its strip, in order: by what a simulated aircraft has flown over (`track.flown`), else by where it is.
 * @param {string[]} [filed] the filed route's words, flown while the strip names no fix
 */
function fixesLeft(facts, track, pointOf, filed = []) {
  const cleared = onwardFixes(facts, track.flown, pointOf);
  const names = cleared.length ? cleared : filed.filter(name => pointOf(name));
  const isRoute = ['ROUTE', 'VECTORED'].includes(facts.lateral.state) || !cleared.length;
  return !track.flown && isRoute ? fromNearestLeg(track, names, pointOf) : names;
}

/**
 * wayAhead of a flight by its strip and where it is, and `rest`, its fixes still ahead.
 * @param {{ facts, track, pointOf, areas, isOwn, filed?: string[], endAt?: { lat, lon }|null }} q
 */
function wayOf({ facts, track, pointOf, areas, isOwn, filed, endAt = null }) {
  const rest = fixesLeft(facts, track, pointOf, filed);
  return { ...wayAhead({ ...vantage(facts, track, rest, pointOf), pointOf, areas, isOwn, endAt,
    clearedFt: clearedFtFrom(track.altFt, facts.vertical) }), rest };
}

/** The same way as wayOf's, whole: `{ legs, heightAt }`. @param {{ facts, track, pointOf, filed?: string[], endAt?: { lat, lon }|null }} q */
function wholeWayOf({ facts, track, pointOf, filed, endAt = null }) {
  return legsAndHeights({ ...vantage(facts, track, fixesLeft(facts, track, pointOf, filed), pointOf), pointOf, endAt, clearedFt: clearedFtFrom(track.altFt, facts.vertical) });
}

module.exports = { sideFor, wayAhead, wayOf, wholeWayOf, fixesLeft };
