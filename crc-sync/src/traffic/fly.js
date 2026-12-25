'use strict';

// How an aircraft of the traffic flies (docs/superpowers/specs/2026-12-22-center-overflights-design.md §3): towards what its
// strip says (flight/cleared-path.js), in the wind, a turn, a climb and a change of speed as an airliner does them. Pure: an
// aircraft goes in, a new one comes out. It keeps where it is, where it points and what it has flown over, so a restart or a
// missed second changes nothing about how it goes on. Flown a while ahead (look-ahead.js) it is also what DCS is told to fly.
//   Aircraft { id, flightId, cruiseKt, lat, lon, levelFt, hdg, kt, course, groundKt, flown }
//     `hdg` where its nose points and `course` where it goes, both true; `levelFt` what its altimeter shows; `kt` true airspeed
//     and `groundKt` what the wind makes of it; `flown` cleared-path.js's Flown, null before its first step
// A heading (VECTORED) is held by the nose, and the wind takes the aircraft where it will; to a fix the nose is turned into the
// wind. A speed on the strip is indicated or a Mach number, and flown only as far as the aircraft can (`minKt`, `maxMach`).
// The hold (4-6-1; AIM 5-3-8) is a racetrack read from place and heading alone: inbound to the fix, a turn to the
// assigned side over it, outbound for the leg, the same turn back in. `dir` is the side of the fix it holds on; a hold
// without one is flown south of the fix. A leg in minutes is flown at the present speed; with neither, the AIM's one
// minute, one and a half above 14,000 ft.

const { bearingDeg, haversineM, projectPos } = require('../geo.js');
const { trueOfIndicated, trueOfMach } = require('../airspeed.js');
const { STILL, headingFor, overGround } = require('../wind.js');
const { MS_PER_KT } = require('../units.js');
const { PASSED_NM, clearedPath, flownOn } = require('../flight/cleared-path.js');
const { wantedAltFt, neededFtMin, nmAlong } = require('../flight/crossings.js');

const M_PER_NM = 1852;
const RAD = Math.PI / 180;
const BANK_DEG = 35;       // what DCS's own pilots bank to (the trial of 2026-12-22)
const FASTEST_TURN = 3;    // degrees a second, the standard rate
const G = 9.80665;
// How fast an airliner climbs through a level, ft/min; above the last one 700
const CLIMBS = Object.freeze([[10000, 2500], [24000, 2000], [30000, 1500], [36000, 1000]]);
const DESCENT_FT_MIN = 1800;
const MOST_DESCENT_FT_MIN = 3000; // to make a crossing (local)

/** What an airliner can do. `mostDownFtMin` only to make a crossing. `upFtPerS` and `downFtPerS` take its level, `degPerS` its true airspeed. */
const RATES = Object.freeze({
  upFtPerS: (levelFt) => (CLIMBS.find(([below]) => levelFt < below)?.[1] ?? 700) / 60,
  downFtPerS: () => DESCENT_FT_MIN / 60,
  mostDownFtMin: MOST_DESCENT_FT_MIN,
  degPerS: (kt) => Math.min(FASTEST_TURN, G * Math.tan(BANK_DEG * RAD) / (kt * MS_PER_KT) / RAD),
  ktPerS: 1,
  minKt: 200,     // indicated
  maxMach: 0.86,
});
const HOLD_SIDE_DEG = Object.freeze({ N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 });
const HOLD_NEAR_NM = 15;   // farther out it flies straight to the fix
const HIGH_HOLD_FT = 14000;
const HOLD_KT = 240;       // indicated; 265 at most above 14,000 ft (AIM 5-3-8)
const HOLD_SLOW_MIN = 3;   // before the fix it slows down for the hold (AIM 5-3-8)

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

/**
 * `ac` a moment later: turning to the heading `want.hdg`, or to the one that makes good `want.course`, climbing or descending
 * to `want.altFt` (down at `want.downFtMin` where the usual rate is too slow), changing to the true airspeed `want.kt`.
 */
function steer(ac, want, dtS, rates = RATES, wind = STILL) {
  const kt = towards(ac.kt, want.kt, rates.ktPerS * dtS);
  const hdg = turned(ac.hdg, want.hdg ?? headingFor(want.course, kt, wind), want.side ?? null, rates.degPerS(kt) * dtS);
  const over = overGround(hdg, kt, wind);
  const way = overGround(ac.hdg + turnTo(ac.hdg, hdg) / 2, kt, wind); // the arc of the step, not the tangent at its end
  const [lat, lon] = projectPos(ac.lat, ac.lon, way.deg, (way.kt * dtS / 3600) * M_PER_NM);
  const ftPerS = want.altFt > ac.levelFt ? rates.upFtPerS(ac.levelFt) : Math.max(rates.downFtPerS(ac.levelFt), (want.downFtMin ?? 0) / 60);
  return { ...ac, lat, lon, hdg, kt, course: over.deg, groundKt: over.kt, levelFt: towards(ac.levelFt, want.altFt, ftPerS * dtS) };
}

function legNmOf(hold, ac) {
  if (hold.legNm) return hold.legNm;
  return (hold.legMin ?? (ac.levelFt > HIGH_HOLD_FT ? 1.5 : 1)) * (ac.groundKt ?? ac.kt) / 60;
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

/**
 * Would a turn to `fix` only circle it? It lies so far inside the turn the aircraft can make to that side that it would not even
 * be passed. Asked more strictly the farther behind the fix is: a turn once begun is not given up again on the way round.
 */
function isInsideTurn(ac, fix, rates) {
  const off = turnTo(ac.hdg, course(ac, fix));
  const radiusNm = ac.kt / 3600 / (rates.degPerS(ac.kt) * RAD);
  const [lat, lon] = projectPos(ac.lat, ac.lon, ac.hdg + Math.sign(off) * 90, radiusNm * M_PER_NM);
  const spareNm = PASSED_NM - 1 + 0.8 * Math.min(1, (180 - Math.abs(off)) / 90);
  return haversineM(lat, lon, fix.lat, fix.lon) / M_PER_NM < radiusNm - spareNm;
}

/** Where the path leads, `{ hdg }` or `{ course, side }`; the present heading when it says nothing. */
function pathWay(ac, path, { pointOf, magVarAt }, rates) {
  if (path.headingMag !== null) return { hdg: norm(path.headingMag + (magVarAt(ac.lat, ac.lon) ?? 0)) };
  const fix = path.fixes.length ? pointOf(path.fixes[0]) : null;
  if (!fix) return { hdg: ac.hdg };
  if (path.hold) return holdCourse(ac, path.hold, fix);
  return isInsideTurn(ac, fix, rates) ? { hdg: ac.hdg } : { course: course(ac, fix) };
}

/**
 * The true airspeed the path asks for: its Mach number or indicated speed as far as the aircraft can, else its cruise, and in a
 * hold, or near it, no more than a holding speed.
 */
function pathKt(ac, { kt, mach, hold, fixes }, { pointOf }, { minKt, maxMach }) {
  const isNear = () => (nmAlong(ac, fixes.filter(pointOf), hold.fix, pointOf) ?? 0) / (ac.groundKt ?? ac.kt) * 60 <= HOLD_SLOW_MIN;
  if (kt === null && mach === null) return hold && isNear() ? Math.min(ac.cruiseKt, trueOfIndicated(HOLD_KT, ac.levelFt)) : ac.cruiseKt;
  const asked = mach === null ? trueOfIndicated(kt, ac.levelFt) : trueOfMach(mach, ac.levelFt);
  return Math.min(trueOfMach(maxMach, ac.levelFt), Math.max(trueOfIndicated(minKt, ac.levelFt), asked));
}

/** The altitude the path asks for now, `{ altFt, downFtMin }`: for the crossings ahead first, as steeply as they need. */
function pathLevel(ac, { altFt, crossings, fixes }, { pointOf }, { mostDownFtMin }) {
  const needs = crossings.map(c => neededFtMin(ac.levelFt, c, (nmAlong(ac, fixes, c.fix, pointOf) ?? 0) - PASSED_NM, ac.groundKt ?? ac.kt));
  return { altFt: wantedAltFt(altFt ?? ac.levelFt, crossings), downFtMin: Math.min(mostDownFtMin, Math.max(0, ...needs)) };
}

/**
 * @param {object} ac an Aircraft (see the head)
 * @param {{ headingMag, fixes, hold, altFt, kt, mach, crossings }} path flight/cleared-path.js's answer for the aircraft
 * @param {{ pointOf: (name) => { lat, lon }|null, magVarAt: (lat, lon) => number|null,
 *   windOver?: (levelFt) => { eastKt, northKt }, rates?: object }} env an unknown variation flies an assigned heading as true
 * @param {number} dtS seconds
 * @returns {object} the aircraft after them; with no altitude assigned it keeps its level, with no speed its cruise
 */
function step(ac, path, env, dtS) {
  const rates = env.rates ?? RATES;
  const want = { ...pathWay(ac, path, env, rates), ...pathLevel(ac, path, env, rates), kt: pathKt(ac, path, env, rates) };
  return steer(ac, want, dtS, rates, env.windOver?.(ac.levelFt));
}

/** The aircraft after `dtS` of doing what its strip says: `step` along the path its facts clear it on, `flown` kept up. */
function follow(ac, facts, env, dtS) {
  const flown = flownOn(facts, ac.flown, ac, env.pointOf);
  return { ...step(ac, clearedPath(facts, flown, env.pointOf, ac), env, dtS), flown };
}

module.exports = { RATES, follow, step, steer };
