'use strict';

// How a simulated aircraft flies (docs/superpowers/specs/2026-12-22-center-overflights-design.md §3): towards what its
// strip says (flight/cleared-path.js), a turn, a climb and a change of speed at the rates of an airliner. Pure: an
// aircraft goes in, a new one comes out. It keeps where it is, where it points and what it has flown over, so a restart or a
// missed second changes nothing about how it goes on.
//   Aircraft { id, flightId, cruiseKt, lat, lon, levelFt, hdg, kt, flown }
//     `hdg` true; `levelFt` what its altimeter shows; `kt` over the ground (no wind); `flown` cleared-path.js's Flown, null
//     before its first step
// The hold (4-6-1; AIM 5-3-8) is a racetrack read from place and heading alone: inbound to the fix, a turn to the
// assigned side over it, outbound for the leg, the same turn back in. `dir` is the side of the fix it holds on; a hold
// without one is flown south of the fix. A leg in minutes is flown at the present speed; with neither, the AIM's one
// minute, one and a half above 14,000 ft.

const { bearingDeg, haversineM, projectPos } = require('../geo.js');
const { clearedPath, flownOn } = require('../flight/cleared-path.js');

const M_PER_NM = 1852;
const RATES = Object.freeze({ ftPerS: 2000 / 60, ktPerS: 4, degPerS: 3 });
const HOLD_SIDE_DEG = Object.freeze({ N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 });
const HOLD_NEAR_NM = 15;   // farther out it flies straight to the fix
const HIGH_HOLD_FT = 14000;

const norm = (deg) => ((deg % 360) + 360) % 360;
/** Signed turn from `a` to `b`, [-180, 180). */
const turnTo = (a, b) => norm(b - a + 180) - 180;
const towards = (from, to, step) => (Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step);
const course = (a, b) => bearingDeg(a.lat, a.lon, b.lat, b.lon);

/** The heading after `dtS` of turning to `want`; `side` 'R' or 'L' turns that way round, null the shorter way. */
function turned(hdg, want, side, stepDeg) {
  const short = turnTo(hdg, want);
  if (Math.abs(short) <= stepDeg) return norm(want);
  const way = side === null ? Math.sign(short) : side === 'L' ? -1 : 1;
  return norm(hdg + way * stepDeg);
}

/** `ac` a moment later, turning to `want.course`, climbing or descending to `want.altFt`, changing to `want.kt`. */
function steer(ac, want, dtS, rates = RATES) {
  const hdg = turned(ac.hdg, want.course, want.side ?? null, rates.degPerS * dtS);
  const kt = towards(ac.kt, want.kt, rates.ktPerS * dtS);
  const [lat, lon] = projectPos(ac.lat, ac.lon, hdg, (kt * dtS / 3600) * M_PER_NM);
  return { ...ac, lat, lon, hdg, kt, levelFt: towards(ac.levelFt, want.altFt, rates.ftPerS * dtS) };
}

function legNmOf(hold, ac) {
  if (hold.legNm) return hold.legNm;
  return (hold.legMin ?? (ac.levelFt > HIGH_HOLD_FT ? 1.5 : 1)) * ac.kt / 60;
}

/** Where a holding aircraft turns to, `{ course, side }` (see the head). */
function holdCourse(ac, hold, fix) {
  const nm = haversineM(ac.lat, ac.lon, fix.lat, fix.lon) / M_PER_NM;
  const toFix = course(ac, fix);
  const leg = legNmOf(hold, ac);
  if (nm > Math.max(HOLD_NEAR_NM, leg + 5)) return { course: toFix, side: null };
  const side = hold.turns === 'L' ? 'L' : 'R';
  const outbound = HOLD_SIDE_DEG[hold.dir] ?? HOLD_SIDE_DEG.S;
  const inbound = norm(outbound + 180);
  const short = nm * Math.cos(turnTo(inbound, toFix) * Math.PI / 180); // NM still to fly to the fix along the inbound course
  if (Math.abs(turnTo(ac.hdg, inbound)) < 90) return short > 0 ? { course: toFix, side: null } : { course: outbound, side };
  return short < leg ? { course: outbound, side: null } : { course: inbound, side };
}

/** The course the path asks for; the present heading when it says nothing. */
function pathCourse(ac, path, { pointOf, magVarAt }) {
  if (path.headingMag !== null) return { course: norm(path.headingMag + (magVarAt(ac.lat, ac.lon) ?? 0)), side: null };
  const fix = path.fixes.length ? pointOf(path.fixes[0]) : null;
  if (!fix) return { course: ac.hdg, side: null };
  return path.hold ? holdCourse(ac, path.hold, fix) : { course: course(ac, fix), side: null };
}

/**
 * @param {object} ac an Aircraft (see the head)
 * @param {{ headingMag, fixes, hold, altFt, kt }} path flight/cleared-path.js's answer for the aircraft
 * @param {{ pointOf: (name) => { lat, lon }|null, magVarAt: (lat, lon) => number|null, rates?: object }} env an unknown
 *   variation flies an assigned heading as true
 * @param {number} dtS seconds
 * @returns {object} the aircraft after them; with no altitude assigned it keeps its level, with no speed its cruise
 */
function step(ac, path, env, dtS) {
  const want = { ...pathCourse(ac, path, env), altFt: path.altFt ?? ac.levelFt, kt: path.kt ?? ac.cruiseKt };
  return steer(ac, want, dtS, env.rates);
}

/** The aircraft after `dtS` of doing what its strip says: `step` along the path its facts clear it on, `flown` kept up. */
function follow(ac, facts, env, dtS) {
  const flown = flownOn(facts, ac.flown, ac, env.pointOf);
  return { ...step(ac, clearedPath(facts, flown, env.pointOf), env, dtS), flown };
}

module.exports = { RATES, follow, step, steer };
