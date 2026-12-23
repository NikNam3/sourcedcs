'use strict';

// A random route across one Center (docs/superpowers/specs/2026-12-22-center-overflights-design.md §5): in at a published entry
// point, up to three fixes, out at a published exit point, with a fix in another Center before and after. Pure but for
// the random numbers it is given.
//   - entry and exit are MIN_ACROSS_NM or more apart and their level rules agree
//   - an end with another Center next to it gets a fix out there: only the Turkish points are published, so those are the
//     made-up ones (sot/tools/points/made-up.json). An end at the outer edge or beyond it needs none
//   - no turn is TURN_DEG or more; the fixes between lie within WAY_DEG of the way to the exit
//   - it crosses two Centers or more without a gap, none twice and none for less than MIN_CROSSED_NM, the asked one for
//     MIN_INSIDE_NM: a corner cut would be two handoffs within a minute
//   - it starts where the way there, its first leg lengthened backwards, comes into the Centers' airspace: the fixes
//     behind that place are left out
// Asking whose airspace a place is in is the slow part (one try walks some hundred places), so a caller on a timer sorts the
// points once and tries one route at a time.

const { bearingDeg, haversineM, projectPos } = require('../geo.js');
const { legsOver } = require('../flight/along.js');
const { stretches } = require('./stretches.js');

const M_PER_NM = 1852;
const TRIES = 200;
const MIN_ACROSS_NM = 150;
const MIN_INSIDE_NM = 50;
const MIN_CROSSED_NM = 20;
const MIN_LEG_NM = 20;
const MAX_OUTER_NM = 300;
const MAX_BETWEEN = 3;
const TURN_DEG = 60;
const WAY_DEG = 30;
const NEXT_TO_NM = 5;
const PASSED_NM = 5;
const LONGEST_NM = 1500;
/** Where whose airspace it is gets looked at: every Center is there at cruise. */
const CRUISE_FT = 33000;

const nmTo = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / M_PER_NM;
const course = (a, b) => bearingDeg(a.lat, a.lon, b.lat, b.lon);
const turn = (a, b) => Math.abs(((b - a + 540) % 360) - 180);
const turnAt = (a, b, c) => turn(course(a, b), course(b, c));
const pick = (random, list) => list[Math.floor(random() * list.length)];
const agree = (a, b) => a === b || a === 'ANY' || b === 'ANY';

/**
 * The points by what a route uses them for; null when a kind is missing and no route can be drawn.
 * @returns {{ entries, exits, outer, between }|null}
 */
function sortPoints(points, ownersAt, through) {
  const facilityAt = ({ lat, lon }) => ownersAt({ lat, lon, altFt: CRUISE_FT })[0]?.facilityId ?? null;
  const isOther = (facilityId) => facilityId !== null && facilityId !== through;
  const nextToOther = (p) => [0, 45, 90, 135, 180, 225, 270, 315].some(deg => {
    const [lat, lon] = projectPos(p.lat, p.lon, deg, NEXT_TO_NM * M_PER_NM);
    return isOther(facilityAt({ lat, lon }));
  });
  const ends = points.filter(p => p.entry || p.exit).map(p => ({ ...p, needsOuter: nextToOther(p) }));
  const plain = points.filter(p => !p.entry && !p.exit);
  const inOther = new Set(plain.filter(p => isOther(facilityAt(p))));
  const sorted = { entries: ends.filter(p => p.entry), exits: ends.filter(p => p.exit), outer: [...inOther], between: plain.filter(p => !inOther.has(p)) };
  return sorted.entries.length && sorted.exits.length && sorted.outer.length ? sorted : null;
}

/** Up to MAX_BETWEEN fixes on the way, each nearer to the exit. */
function between(random, from, to, candidates) {
  const out = [];
  let at = from;
  for (let left = Math.floor(random() * (MAX_BETWEEN + 1)); left > 0; left--) {
    const rest = nmTo(at, to);
    const next = pick(random, candidates.filter(p => nmTo(at, p) >= MIN_LEG_NM && nmTo(p, to) >= MIN_LEG_NM && nmTo(p, to) < rest
      && turn(course(at, p), course(at, to)) <= WAY_DEG));
    if (!next) break;
    out.push(next);
    at = next;
  }
  return out;
}

/** The fixes of one try, or null. */
function fixesOf(random, { entries, exits, outer, between: middle }) {
  const entry = pick(random, entries);
  const exit = pick(random, exits.filter(p => nmTo(entry, p) >= MIN_ACROSS_NM && agree(entry.entry, p.exit)));
  if (!exit) return null;
  const inner = [entry, ...between(random, entry, exit, middle), exit];
  const reached = (end, p) => nmTo(end, p) >= MIN_LEG_NM && nmTo(end, p) <= MAX_OUTER_NM;
  const before = entry.needsOuter ? pick(random, outer.filter(p => reached(entry, p) && turnAt(p, entry, inner[1]) < TURN_DEG)) : null;
  const after = exit.needsOuter ? pick(random, outer.filter(p => reached(exit, p) && turnAt(inner.at(-2), exit, p) < TURN_DEG)) : null;
  if (before === undefined || after === undefined || (before && before === after)) return null;
  const fixes = [before, ...inner, after].filter(Boolean);
  if (fixes.some((p, i) => i > 0 && i < fixes.length - 1 && turnAt(fixes[i - 1], p, fixes[i + 1]) >= TURN_DEG)) return null;
  return { fixes, level: entry.entry === 'ANY' ? exit.exit : entry.entry };
}

/** Where the first leg, lengthened backwards, comes into the Centers' airspace; the first fix itself when it lies outside. */
function startOf(fixes, ownersAt) {
  const [first, second] = fixes;
  const back = (course(first, second) + 180) % 360;
  let nm = 0;
  for (const s of stretches(legsOver(first, [], back), CRUISE_FT, ownersAt, LONGEST_NM)) {
    if (s.facilityId === null) break;
    nm = s.toNm;
  }
  const [lat, lon] = projectPos(first.lat, first.lon, back, nm * M_PER_NM);
  return { lat, lon };
}

/** The Centers the way crosses one after the other, `through` among them; null when it does not do what a route has to. */
function crossing(legs, ownersAt, through) {
  let centers = [];
  for (const s of stretches(legs, CRUISE_FT, ownersAt, LONGEST_NM)) {
    const crossed = s.toNm - s.fromNm;
    if (s.facilityId === null) {
      if (centers.length >= 2 && centers.some(c => c.facilityId === through)) return centers;
      centers = [];
    } else if (crossed < (s.facilityId === through ? MIN_INSIDE_NM : MIN_CROSSED_NM) || centers.some(c => c.facilityId === s.facilityId)) {
      return null;
    } else centers.push(s);
  }
  return null;
}

/** The place `nm` along `legs`. */
function placeAt(legs, nm) {
  const leg = legs.find(l => l.toNm >= nm);
  const [lat, lon] = projectPos(leg.from.lat, leg.from.lon, leg.courseDeg, (nm - leg.fromNm) * M_PER_NM);
  return { lat, lon };
}

/**
 * One try.
 * @param {() => number} random @param {object} sorted sortPoints' @param {Function} ownersAt @param {string} through
 * @returns {object|null} drawRoute's route, or null
 */
function tryRoute(random, sorted, ownersAt, through) {
  const drawn = fixesOf(random, sorted);
  if (!drawn) return null;
  const legs = legsOver(startOf(drawn.fixes, ownersAt), drawn.fixes);
  const centers = crossing(legs, ownersAt, through);
  if (!centers) return null;
  const startNm = centers[0].fromNm;
  const ahead = legs.filter(l => l.to !== null && l.toNm > startNm + PASSED_NM);
  if (!ahead.length) return null;
  const start = placeAt(legs, startNm);
  return { start, startHdg: course(start, ahead[0].to), fixes: ahead.map(l => l.to.name), level: drawn.level,
    centers: centers.map(c => ({ ...c, fromNm: c.fromNm - startNm, toNm: c.toNm - startNm })) };
}

/**
 * @param {object} d
 * @param {() => number} d.random [0, 1)
 * @param {Array<{ name, lat, lon, entry: 'ODD'|'EVEN'|'ANY'|null, exit }>} d.points points/published-points.js all()
 * @param {(point: { lat, lon, altFt }) => Array<{ facilityId, ownerPositionIds }>} d.ownersAt whose airspace a place is in
 * @param {string} d.through the Facility id of the Center to cross
 * @returns {{ start: { lat, lon }, startHdg: number, fixes: string[], level: 'ODD'|'EVEN'|'ANY',
 *   centers: Array<{ facilityId, ownerPositionIds, fromNm, toNm }> }|null} `centers` in the order they are crossed, in NM from
 *   the start; null when TRIES tries gave no route
 */
function drawRoute({ random, points, ownersAt, through }) {
  const sorted = sortPoints(points, ownersAt, through);
  for (let i = 0; sorted && i < TRIES; i++) {
    const route = tryRoute(random, sorted, ownersAt, through);
    if (route) return route;
  }
  return null;
}

module.exports = { sortPoints, tryRoute, drawRoute };
