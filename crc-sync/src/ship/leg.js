'use strict';

// Where a leg into the wind lies (design §5, "Limits" and "The planner"). Pure; poses on the chart's plane, minutes.
// A leg is one straight line, from the moment she is on course to the last minute of its windows. On it:
//   - she is in her sea, with SHIP.aheadNm of airspace ahead of her
//   - for a recovery SHIP.sternNm astern too, for the stack; a launch alone does not need it
// Among the legs that fit the cheapest is taken: in time first, then with a way back to a good start for the next window (else she
// would end in a corner), then near the best wind, near the last course (the escorts follow a small change only) and near the
// middle. What cannot be had whole is cut short, if it may be.

const { angleDiff } = require('../flight-runtime/nav.js');
const { LIMITS } = require('../flight/ship/limits.js');
const { SHIP } = require('./tuning.js');
const { RAD, step, minutesOf } = require('./track.js');
const { transit, staysIn } = require('./ways.js');

// what things cost, in degrees of a course bent away from the best wind (local)
const COST = Object.freeze({
  lateMin: 100, noWayBackMin: 20, fromMiddleNm: 0.3, slowKt: 2, earlyMin: 0.5,
  swingDeg: 0.3, swingHurriedDeg: 10, // the escorts' way round to their new stations, with an hour and with 25 minutes
});
const [HURRIED_MIN, CALM_MIN] = [25, 60];
const TURNS_MIN = 14;      // what the turns at both ends of a way take, about
const SLOW_KT = 6;         // a way that needs less than this is a start chosen too near
const LOOKED_AT = 80;      // of the cheapest starts, so many are looked at closely
const NEAR_BEST = 15;      // courses that cost so much more than the best still make a good start
// an ordinary event: steady, a launch, the gap, a recovery
const USUAL_LEG_MIN = SHIP.steadyMin + LIMITS.usualMinutes.LAUNCH + LIMITS.gapMin + LIMITS.usualMinutes.RECOVERY;

const isClearAt = (chart, p, courseDeg, { lands, deckDeg }) => chart.isSea(p) && chart.aheadNm(p, courseDeg) >= SHIP.aheadNm
  && (!lands || chart.asternNm(p, courseDeg, deckDeg) >= SHIP.sternNm);

/** Is a leg of `nm` from `start` clear from its first to its last minute? `how`: { lands, deckDeg } */
function legFits(chart, start, nm, how) {
  if (!isClearAt(chart, start, start.h, how) || chart.aheadNm(start, start.h) < nm) return false;
  return [0.5, 1].every(share => isClearAt(chart, step(start, 'S', nm * share), start.h, how)) && staysIn(start, [['S', nm]], chart.isSea);
}

/** How many minutes she can go straight on from here before a leg is no longer clear, at most `mostMin`. */
function roomMin(chart, pose, kt, how, mostMin = 240) {
  let min = 0;
  while (min < mostMin && isClearAt(chart, step(pose, 'S', kt * (min + 1) / 60), pose.h, how)) min += 1;
  return min;
}

/** How many minutes until she leaves her sea, straight on from here. */
function edgeMin(chart, pose, kt, mostMin = 240) {
  let min = 0;
  while (min < mostMin && chart.isSea(step(pose, 'S', kt * (min + 1) / 60))) min += 1;
  return min;
}

/** The places from where an ordinary event could start in this wind: what she must be able to get back to. */
function goodStarts(chart, courses, deckDeg) {
  const near = courses.filter(c => c.cost <= courses[0].cost + NEAR_BEST);
  return chart.spots.filter(s => near.some(c => legFits(chart, { ...s, h: c.courseDeg }, c.kt * USUAL_LEG_MIN / 60, { lands: true, deckDeg })));
}

/** Turning onto the course right here, either way round: the quickest start there is. */
function startsHere(from, courseDeg) {
  return ['R', 'L'].map((side) => {
    const turn = ((side === 'R' ? courseDeg - from.h : from.h - courseDeg) % 360 + 360) % 360;
    const nm = turn * RAD * SHIP.turnRadiusNm;
    const { x, y } = step(from, side, nm);
    return { x, y, wayMin: minutesOf(nm, SHIP.turnKt) };
  });
}

/** Every start and course that could do, the cheapest first, judged roughly: distances instead of ways. */
function roughly(q, legMin, courses) {
  const { chart, from, availMin, axisDeg, start, lands, deckDeg } = q;
  const hurry = Math.min(1, Math.max(0, (CALM_MIN - availMin) / (CALM_MIN - HURRIED_MIN)));
  const perDeg = COST.swingDeg + (COST.swingHurriedDeg - COST.swingDeg) * hurry;
  const out = [];
  for (const course of courses) {
    const h = course.courseDeg;
    const nm = course.kt * legMin / 60;
    const swing = axisDeg === null ? 0 : angleDiff(h, axisDeg) * perDeg;
    for (const s of start ? [start] : [...chart.spots, ...startsHere(from, h)]) {
      if (!chart.isSea(s) || chart.aheadNm(s, h) < nm || (lands && chart.asternNm(s, h, deckDeg) < SHIP.sternNm)) continue;
      const pose = { x: s.x, y: s.y, h };
      const awayNm = Math.hypot(s.x - from.x, s.y - from.y);
      const lateMin = Math.max(0, (s.wayMin ?? minutesOf(awayNm, SHIP.maxKt) + TURNS_MIN) - availMin);
      const slowKt = Math.max(0, SLOW_KT - minutesOf(awayNm, 1) / Math.max(1, availMin - TURNS_MIN));
      const mid = step(pose, 'S', nm / 2);
      const own = course.cost + swing + Math.hypot(mid.x, mid.y) * COST.fromMiddleNm;
      out.push({ course, pose, own, rough: own + lateMin * COST.lateMin + slowKt * COST.slowKt });
    }
  }
  return out.sort((a, b) => a.rough - b.rough);
}

/** The best leg of `legMin` minutes with `spareMin` of room behind it, or null. */
function legOf(q, legMin, spareMin, courses) {
  const { chart, from, availMin, backMin, starts } = q;
  const isLost = !chart.isSea(from);
  let best = null;
  let looked = 0;
  for (const { course, pose, own } of roughly(q, legMin, courses)) {
    if (looked >= LOOKED_AT) break;
    if (!legFits(chart, pose, course.kt * (legMin + spareMin) / 60, q)) continue;
    looked += 1;
    const way = transit(from, pose, availMin, chart.isSea, isLost ? { isWater: chart.isWater } : {});
    if (!way) continue;
    const allMin = legMin + way.earlyMin;
    if (way.earlyMin > 0 && !legFits(chart, pose, course.kt * (allMin + spareMin) / 60, q)) continue;
    const end = step(pose, 'S', course.kt * allMin / 60);
    const backNm = Math.min(...starts.map(s => Math.hypot(s.x - end.x, s.y - end.y)));
    const noWayBack = Number.isFinite(backNm) ? Math.max(0, minutesOf(backNm, SHIP.maxKt) + TURNS_MIN - backMin) : 0;
    const cost = own + way.lateMin * COST.lateMin + noWayBack * COST.noWayBackMin + way.earlyMin * COST.earlyMin;
    if (!best || cost < best.cost) best = { cost, start: pose, course, parts: way.parts, lateMin: way.lateMin, mins: allMin };
  }
  return best;
}

/**
 * @param {object} q
 * @param {Chart} q.chart @param {{ x, y, h }} q.from where she is @param {number} q.availMin until she must be on course
 * @param {number} q.mins on course @param {boolean} q.lands @param {number} q.deckDeg
 * @param {Array} q.courses wind-course.js coursesIntoWind's, or the one that is fixed
 * @param {number|null} q.axisDeg the course the escorts stand for; null: unknown, no course is preferred for them
 * @param {{ x, y }|null} [q.start] a start that is fixed
 * @param {number} q.backMin from the end of the leg until she must be able to start again at one of @param {Array} q.starts
 * @param {boolean} q.mayCut the leg may be shorter than asked
 * @returns {{ start, course, parts, lateMin, mins, cutMin }|null} `mins` with what she comes early
 */
function chooseLeg(q) {
  const spareMin = q.lands ? SHIP.goAroundMin : 0;
  const tries = [{ cutMin: 0, spareMin }, ...(spareMin ? [{ cutMin: 0, spareMin: 0 }] : [])];
  if (q.mayCut) for (let cutMin = SHIP.cutStepMin; q.mins - cutMin > SHIP.steadyMin; cutMin += SHIP.cutStepMin) tries.push({ cutMin, spareMin: 0 });
  for (const t of tries) {
    const leg = legOf(q, q.mins - t.cutMin, t.spareMin, q.courses);
    if (leg) return { ...leg, cutMin: t.cutMin };
  }
  return null;
}

module.exports = { chooseLeg, legFits, roomMin, edgeMin, goodStarts };
