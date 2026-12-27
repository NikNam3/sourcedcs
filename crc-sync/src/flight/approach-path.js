'use strict';

// The way down a published approach (docs/adr/0216): from the strip's approach clearance, the procedure and where the aircraft
// is, the course, the height and the speed it is to fly now. Pure; traffic/fly.js flies it.
//   Leg { version, end, start, fix, leg }   what the aircraft remembers, kept with it (traffic/fleet.js); null: on no approach.
//                                    `start` and `fix` the start it took, none from a vector
//     HEADING   on the vector it was cleared on (5-9-1), until it meets the final course
//     START     direct to the start fix of HI or LO; IN from there to the final course where neither arc nor that course begins
//     ARC       round the navaid to the final course; FINAL   on it, down to the runway
//     AROUND    going around, still before the missed approach point; cleared again from there it begins anew, at the start fix
//     MISSED    past the missed approach point, straight on and to the missed approach's fix; HOLD   there
// Which start (4-8-1 a 1 b): the one said, else the one it was cleared to or that lies on its route. With none of them the strip
// does not say how to begin, and there is no way: the caller flies on as the strip said before.
// A missed approach given early is flown along the approach to the missed approach point, then on (AIM 5-5-5, 4-8-9).
// Height: the approach clearance is a descent, never a climb. Until established the last assigned altitude or the one of
// "maintain until established" (4-8-1); then down to the lowest published for the stretch it is on, the next fix's, and past the
// final approach fix the glidepath, for all but an ILS not below a step-down before its fix. A missed approach climbs.

const { onLine, turnTo, nmBetween, bearing, norm } = require('./approach-procedure.js');
const { CHART_APPROACHES } = require('./facts/lateral-args.js');

const FT_PER_NM = 1852 / 0.3048;
const RAD = Math.PI / 180;
const DEG_PER_NM = 90;          // how hard it turns back to a line it is beside,
const EASY_KT = 180;            // up to this ground speed; faster, by as much less, as its turns are wider
const MOST_CUT_DEG = 45;
const ESTABLISHED_NM = 0.5;
const BESIDE_NM = 0.1;          // on the final course already: this near,
const NEEDLE_DEG = 1;           // or the course needle this little off the middle, seen from the threshold
const ESTABLISHED_DEG = 30;
const HALF_SCALE_DEG = Object.freeze({ ILS: 1.25, LOC: 1.25, TAC: 5 }); // half the needle's way, a localizer's and a TACAN's
const STEADY_DEG = 10;
const OVER_NM = 0.5;            // a fix this near is reached, whatever the turn after it
const SLOW_EARLY_NM = 2;        // before the final approach fix, for the final approach speed
const VECTOR_SLOW_NM = 20;      // on a vector: the distance of a usual downwind and base
const WITH_APPROACH = Object.freeze(['APPROACH_CLEARED', 'MISSED_APPROACH']);
const LEGS = Object.freeze(['HEADING', 'START', 'IN', 'ARC', 'FINAL', 'AROUND', 'MISSED', 'HOLD']);
const KEPT = Object.freeze(['IN', 'ARC', 'FINAL']);

const clamp = (v, most) => Math.max(-most, Math.min(most, v));
const courseOf = (ac) => ac.course ?? ac.hdg;

/** NM of the turn: how far beside its new course an aircraft must begin it, and how far before a fix. */
const asideNm = (radiusNm, deg) => radiusNm * (1 - Math.cos(deg * RAD));
const beforeNm = (radiusNm, deg) => (deg > 120 ? 0 : radiusNm * Math.tan(deg / 2 * RAD));

/** The start fix the clearance means (the head), or null. */
function startFor({ approach, route }, { starts }) {
  if (approach.start) return starts.find(s => s.name === approach.start) ?? null;
  if (approach.joins?.fix) return starts.find(s => s.fix === approach.joins.fix) ?? null;
  const onRoute = starts.filter(s => (route ?? []).includes(s.fix));
  if (onRoute.length === 1) return onRoute[0];
  return starts.length === 1 ? starts[0] : null;
}

/** Cleared on a vector to the final approach course (5-9-1), with no start said. */
const isFromVector = ({ start, joins }) => !start && joins !== null && Object.hasOwn(joins, 'heading');

/** Whether the clearance, `{ approach, route }`, says how to begin the procedure. */
const saysHow = (cleared, procedure) => isFromVector(cleared.approach) || startFor(cleared, procedure) !== null;

/** The Leg a new approach clearance begins with; cleared again on the same approach it flies on. */
function begun(lateral, was, procedure) {
  const { approach } = lateral.values;
  const made = { version: lateral.version ?? null, end: procedure.end, start: null, fix: null };
  const isSame = was !== null && was.end === procedure.end && KEPT.includes(was.leg) && (!approach.start || was.start === approach.start);
  if (isSame) return { ...was, version: made.version };
  if (isFromVector(approach)) return { ...made, leg: 'HEADING' };
  const start = startFor(lateral.values, procedure);
  return start && { ...made, start: start.name, fix: start.fix, leg: 'START' };
}

const startOf = (leg, { starts }) => starts.find(s => s.fix === leg.fix);

/** Which way round the arc from `start`: 1 clockwise, -1 the other way. */
const arcSide = ({ navaid, final }, start) => Math.sign(turnTo(bearing(navaid, start), bearing(navaid, final[0])));

/** The course the leg after the start fix begins with, at that fix. */
function courseFrom(start, procedure) {
  if (start.arcNm !== null) return norm(bearing(procedure.navaid, start) + 90 * arcSide(procedure, start));
  return isOnFinal(start, procedure) ? procedure.courseTrue : bearing(start, procedure.final[0]);
}

const isOnFinal = (place, { threshold, courseTrue }) => Math.abs(onLine(place, threshold, courseTrue).rightNm) <= ESTABLISHED_NM;

/** Time to turn onto the final course: near enough beside it for the turn, and on the way towards it. */
function meetsFinal(ac, radiusNm, { threshold, courseTrue, missedNm }) {
  const { alongNm, rightNm } = onLine(ac, threshold, courseTrue);
  if (alongNm <= missedNm) return false;
  const turn = turnTo(courseOf(ac), courseTrue);
  if (Math.abs(rightNm) <= Math.max(BESIDE_NM, alongNm * Math.tan(NEEDLE_DEG * RAD))) return true;
  const isClosing = Math.sign(turn) !== -Math.sign(rightNm);
  return isClosing && Math.abs(rightNm) <= asideNm(radiusNm, Math.min(90, Math.abs(turn))) + 0.05;
}

/** Is the aircraft to turn at `fix` now, onto `next`? */
function reaches(ac, fix, next, radiusNm) {
  const nm = nmBetween(ac, fix);
  const isPast = nm < 3 && Math.abs(turnTo(courseOf(ac), bearing(ac, fix))) > 90;
  return isPast || nm <= Math.max(OVER_NM, beforeNm(radiusNm, Math.abs(turnTo(courseOf(ac), next))));
}

/** The leg after `leg`, or `leg` while it is flown. */
function advanced(leg, ac, radiusNm, procedure, isMissed) {
  if (leg.leg === 'START') {
    const start = startOf(leg, procedure);
    if (!reaches(ac, start, courseFrom(start, procedure), radiusNm)) return leg;
    return { ...leg, leg: start.arcNm !== null ? 'ARC' : isOnFinal(start, procedure) ? 'FINAL' : 'IN' };
  }
  if (['HEADING', 'IN', 'ARC'].includes(leg.leg)) return meetsFinal(ac, radiusNm, procedure) ? { ...leg, leg: 'FINAL' } : leg;
  const { missed, threshold, courseTrue, missedNm } = procedure;
  if (isMissed && ['FINAL', 'AROUND'].includes(leg.leg)) return { ...leg, leg: onLine(ac, threshold, courseTrue).alongNm <= missedNm ? 'MISSED' : 'AROUND' };
  if (leg.leg === 'MISSED' && missed.hold) return reaches(ac, missed, bearing(ac, missed), radiusNm) ? { ...leg, leg: 'HOLD' } : leg;
  return leg;
}

/**
 * The leg the aircraft is on now.
 * @param {object|null} was the Leg so far
 * @param {object} lateral the flight's lateral fact
 * @param {{ lat, lon, hdg, course }} ac the aircraft
 * @param {number} radiusNm of the turn it can make now
 * @param {(type, end) => object|null} procedureOf approaches/approaches.js's
 * @returns {{ leg: object, procedure: object }|null} null: on no approach a chart describes, or none the strip says how to begin
 */
function approachOn(was, lateral, ac, radiusNm, procedureOf) {
  if (!WITH_APPROACH.includes(lateral?.state) || !CHART_APPROACHES.includes(lateral.values.approach.type)) return null;
  const { approach } = lateral.values;
  const procedure = procedureOf(approach.type, approach.runwayEnd);
  if (!procedure) return null;
  const isMissed = lateral.state === 'MISSED_APPROACH';
  const isKnown = was && was.version === (lateral.version ?? null);
  const leg = isKnown ? was : isMissed && was ? { ...was, version: lateral.version ?? null } : begun(lateral, was, procedure);
  return leg && { leg: advanced(leg, ac, radiusNm, procedure, isMissed), procedure };
}

/** How far off a line's course it flies to come back to it from `besideNm`. */
const cutDeg = (besideNm, ac) => clamp(besideNm * DEG_PER_NM * Math.min(1, EASY_KT / (ac.groundKt ?? ac.kt)), MOST_CUT_DEG);

/** Where to, by leg: `{ hdg }`, `{ course }`, `{ to }` a place to fly direct to, or `{ hold }` at a place. */
function wayOf(leg, lateral, ac, magVar, procedure) {
  const { threshold, courseTrue, navaid, final, missed } = procedure;
  switch (leg.leg) {
    case 'HEADING': {
      const { heading } = lateral.values.approach.joins ?? { heading: null };
      return { hdg: Number.isInteger(heading) ? norm(heading + magVar) : ac.hdg };
    }
    case 'START': return { to: startOf(leg, procedure) };
    case 'IN': return { to: final[0] };
    case 'ARC': {
      const start = startOf(leg, procedure);
      const side = arcSide(procedure, start);
      const outsideNm = nmBetween(navaid, ac) - start.arcNm;
      return { course: norm(bearing(navaid, ac) + side * (90 + cutDeg(outsideNm, ac))) };
    }
    case 'FINAL':
    case 'AROUND': return { course: norm(courseTrue - cutDeg(onLine(ac, threshold, courseTrue).rightNm, ac)) };
    case 'HOLD': return { hold: missed.hold };
    default: return { to: missed };
  }
}

/** Is it on the final approach course, and along it? */
function isOnCourse(ac, { threshold, courseTrue }) {
  return Math.abs(onLine(ac, threshold, courseTrue).rightNm) <= ESTABLISHED_NM && Math.abs(turnTo(courseOf(ac), courseTrue)) <= ESTABLISHED_DEG;
}

/**
 * Would its pilot say "established" (P/CG ESTABLISHED: stable on the approach)? On the final approach course by the needle, along it,
 * and not before the published final course begins. Narrower than isOnCourse, which is when it may start down.
 */
function isEstablishedOn(ac, procedure) {
  const { alongNm, rightNm } = onLine(ac, procedure.threshold, procedure.courseTrue);
  return alongNm > 0 && alongNm <= procedure.final[0].nm && Math.atan2(Math.abs(rightNm), alongNm) / RAD <= HALF_SCALE_DEG[procedure.type]
    && Math.abs(turnTo(courseOf(ac), procedure.courseTrue)) <= STEADY_DEG;
}

/** Is it on a published stretch, so that its altitudes apply (4-8-1)? */
function isEstablished(leg, ac, procedure) {
  const { navaid } = procedure;
  if (leg.leg === 'IN') return true;
  if (leg.leg === 'ARC') return Math.abs(nmBetween(navaid, ac) - startOf(leg, procedure).arcNm) <= ESTABLISHED_NM;
  return leg.leg === 'FINAL' && isOnCourse(ac, procedure);
}

/** The lowest height on the final course `alongNm` from the threshold: the next fix's, then the glidepath. */
function lowestFt(alongNm, { final, fafNm, thresholdFt, descent, hasGlideslope }) {
  const next = final.find(f => f.nm < alongNm);
  if (alongNm > fafNm) return next.minFt;
  const pathFt = thresholdFt + descent.tchFt + Math.max(0, alongNm) * FT_PER_NM * Math.tan(descent.angleDeg * RAD);
  return hasGlideslope || !next ? pathFt : Math.max(next.minFt, pathFt);
}

/** The altitude to fly now. */
function altFtOf(leg, lateral, ac, assignedFt, procedure) {
  const { final, threshold, courseTrue, missed } = procedure;
  const onFinal = leg.leg === 'FINAL';
  const publishedFt = onFinal ? lowestFt(onLine(ac, threshold, courseTrue).alongNm, procedure) : final[0].minFt;
  if (lateral.state === 'MISSED_APPROACH') {
    if (['HEADING', 'START'].includes(leg.leg)) return ac.levelFt;
    return ['IN', 'ARC'].includes(leg.leg) ? Math.max(missed.climbFt, publishedFt) : missed.climbFt;
  }
  if (isEstablished(leg, ac, procedure)) return Math.min(ac.levelFt, publishedFt);
  const { maintainUntilEstablished: until } = lateral.values.approach;
  const toldFt = until === null ? assignedFt ?? ac.levelFt : until * 100;
  return ['HEADING', 'START'].includes(leg.leg) ? toldFt : Math.min(ac.levelFt, toldFt); // in the turn onto the next stretch
}

/** How steeply to come down, ft/min, to be at the final course's first altitude after the arc and at the glidepath's foot on it. */
function downFtMinOf(leg, ac, procedure) {
  const { navaid, final, faf, fafNm, threshold, courseTrue } = procedure;
  const ftMin = (toFt, nm) => Math.max(0, ac.levelFt - toFt) / (Math.max(nm, 0.1) / (ac.groundKt ?? ac.kt) * 60);
  if (leg.leg === 'ARC') {
    const left = Math.abs(turnTo(bearing(navaid, ac), bearing(navaid, final[0]))) * RAD * startOf(leg, procedure).arcNm;
    return ftMin(final[0].minFt, left);
  }
  const { alongNm } = onLine(ac, threshold, courseTrue);
  return leg.leg === 'FINAL' && alongNm > fafNm ? ftMin(final.find(f => f.fix === faf).minFt, alongNm - fafNm) : 0;
}

/** How far it is to fly to the final approach fix; null where the way there is not published. */
function toFafNm(leg, ac, { navaid, final, fafNm, threshold, courseTrue }, startNm) {
  const alongNm = (place) => onLine(place, threshold, courseTrue).alongNm - fafNm;
  if (leg.leg === 'FINAL') return alongNm(ac);
  if (leg.leg === 'IN') return nmBetween(ac, final[0]) + alongNm(final[0]);
  if (leg.leg !== 'ARC') return null;
  return Math.abs(turnTo(bearing(navaid, ac), bearing(navaid, final[0]))) * RAD * startNm + alongNm(final[0]);
}

/** Which of the type's speeds: `arcKt`, `finalKt`, or null while it is still far. */
function speedOf(leg, ac, procedure, { arcKt, finalKt }, slowNm, finalSlowNm) {
  const { alongNm } = onLine(ac, procedure.threshold, procedure.courseTrue);
  if (leg.leg === 'FINAL') return alongNm <= procedure.fafNm + Math.max(SLOW_EARLY_NM, finalSlowNm) ? finalKt : arcKt;
  if (leg.leg === 'START') return nmBetween(ac, startOf(leg, procedure)) <= slowNm ? arcKt : null;
  if (leg.leg === 'HEADING') return nmBetween(ac, procedure.threshold) <= VECTOR_SLOW_NM ? arcKt : null;
  return arcKt;
}

/**
 * What to fly now on `leg`.
 * @param {{ leg: object, procedure: object }} on approachOn's
 * @param {object} lateral @param {object} ac with `levelFt`
 * @param {{ assignedFt: number|null, magVar: number, speeds: { arcKt, finalKt }, slowNm: number, finalSlowNm?: number }} d `slowNm` what it needs to slow
 *   down for the start, `finalSlowNm` for the final approach
 * @returns {{ hdg?, course?, to?, hold?, altFt: number, downFtMin: number, kt: number|null }} `kt` indicated; null: as before the approach;
 *   `fafNm` how far to the final approach fix, null where that is not published
 */
function approachWay({ leg, procedure }, lateral, ac, { assignedFt, magVar, speeds, slowNm, finalSlowNm = 0 }) {
  return { ...wayOf(leg, lateral, ac, magVar, procedure), altFt: altFtOf(leg, lateral, ac, assignedFt, procedure),
    downFtMin: downFtMinOf(leg, ac, procedure), kt: speedOf(leg, ac, procedure, speeds, slowNm, finalSlowNm),
    fafNm: toFafNm(leg, ac, procedure, leg.leg === 'ARC' ? startOf(leg, procedure).arcNm : null) };
}

module.exports = { SLOW_EARLY_NM, LEGS, startFor, startOf, arcSide, isOnFinal, saysHow, approachOn, approachWay, isEstablishedOn, lowestFt };
