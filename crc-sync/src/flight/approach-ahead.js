'use strict';

// The published way still ahead of a flight cleared for an approach or going around, as places: what the map draws and what its label calls the next fix
// (docs/adr/0201, 0216). The same way traffic/fly.js flies by approach-path.js, seen whole instead of a moment at a time. Pure.
//   cleared        the start fix, its arc, the fixes of the final, the runway end; without a published approach the runway end alone
//   going around   on along the approach to the runway, then the missed approach's fix (AIM 5-5-5)
// Where on it a simulated aircraft is it remembers (approach-path.js Leg). One flown by a player does not: on the final by where it is, on the arc when it
// is near it and between its ends, else still before the start fix.

const { onLine, turnTo, nmBetween, bearing } = require('./approach-procedure.js');
const { startFor, startOf, arcSide, isOnFinal } = require('./approach-path.js');
const { projectPos } = require('../geo.js');

const M_PER_NM = 1852;
const ARC_STEP_DEG = 5;
const NEAR_ARC_NM = 1;
const AT_THRESHOLD_NM = 0.1;

const isOnApproach = (lateral) => ['APPROACH_CLEARED', 'MISSED_APPROACH'].includes(lateral.state) && Boolean(lateral.values.approach);

const placeOf = ({ fix, lat, lon }) => ({ name: fix, lat, lon });

/** Degrees still to go round the navaid from `at` to the final course, the way the arc is flown; negative once past it. */
const arcLeftDeg = (at, start, procedure) => arcSide(procedure, start) * turnTo(bearing(procedure.navaid, at), bearing(procedure.navaid, procedure.final[0]));

/** The arc between `at` and the final course, without its ends. */
function arcFrom(at, start, procedure) {
  const { navaid } = procedure;
  const from = bearing(navaid, at);
  const places = [];
  for (let deg = ARC_STEP_DEG; deg < arcLeftDeg(at, start, procedure); deg += ARC_STEP_DEG) {
    const [lat, lon] = projectPos(navaid.lat, navaid.lon, from + arcSide(procedure, start) * deg, start.arcNm * M_PER_NM);
    places.push({ name: null, lat, lon });
  }
  return places;
}

/** Where on the approach one is that remembers nothing: a Leg's `leg` and `fix`. */
function guessed(lateral, at, procedure) {
  const { alongNm } = onLine(at, procedure.threshold, procedure.courseTrue);
  const start = startFor(lateral.values, procedure);
  if (lateral.state === 'MISSED_APPROACH') return { leg: alongNm <= procedure.missedNm ? 'MISSED' : 'AROUND' };
  if (isOnFinal(at, procedure) && alongNm > 0 && alongNm <= procedure.final[0].nm) return { leg: 'FINAL' };
  if (!start) return { leg: 'HEADING' };
  const isOnArc = start.arcNm !== null && Math.abs(nmBetween(procedure.navaid, at) - start.arcNm) <= NEAR_ARC_NM
    && arcLeftDeg(at, start, procedure) > 0 && arcLeftDeg(at, start, procedure) < arcLeftDeg(start, start, procedure);
  return { leg: isOnArc ? 'ARC' : 'START', fix: start.fix };
}

/** The fixes of the final before `alongNm` from the threshold. */
const finalFrom = ({ final }, alongNm) => final.filter(f => f.nm > AT_THRESHOLD_NM && f.nm < alongNm).map(placeOf);

/** The approach still ahead on `leg`, without the runway. */
function publishedAhead(leg, at, procedure) {
  const whole = finalFrom(procedure, Infinity);
  if (leg.leg === 'IN') return whole;
  if (leg.leg === 'ARC') return [...arcFrom(at, startOf(leg, procedure), procedure), ...whole];
  if (leg.leg !== 'START') return finalFrom(procedure, onLine(at, procedure.threshold, procedure.courseTrue).alongNm);
  const start = startOf(leg, procedure);
  return [placeOf(start), ...(start.arcNm === null ? [] : arcFrom(start, start, procedure)), ...whole.filter(p => p.name !== start.fix)];
}

/**
 * @param {object} lateral the flight's, isOnApproach
 * @param {{ lat, lon, approachLeg?: object|null }} at its track
 * @param {object|null} procedure approach-procedure.js's @param {{ lat, lon }|null} threshold of the runway end it is cleared to
 * @returns {{ name: string|null, lat: number, lon: number }[]} `name` null for a place on an arc; the runway end by its number
 */
function approachAhead(lateral, at, procedure, threshold) {
  const isMissed = lateral.state === 'MISSED_APPROACH';
  const { runwayEnd } = lateral.values.approach;
  const runway = threshold ? [{ name: runwayEnd.split('/')[1], lat: threshold.lat, lon: threshold.lon }] : [];
  if (!procedure) return isMissed ? [] : runway;
  const leg = at.approachLeg?.end === runwayEnd ? at.approachLeg : guessed(lateral, at, procedure);
  const missed = isMissed ? [placeOf(procedure.missed)] : [];
  return ['MISSED', 'HOLD'].includes(leg.leg) ? missed : [...publishedAhead(leg, at, procedure), ...runway, ...missed];
}

module.exports = { isOnApproach, approachAhead };
