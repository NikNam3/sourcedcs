'use strict';

// The control triggers (docs/wip/DES-STATE-MODEL.md §5.2 control, §6.4; H199, 2-1-15; STATE-MODEL-PLAN-S1 Task 7;
// questions.md Q17). A trigger is a condition, re-checked on every change (Task 14 calls triggerMet after each one), so a
// late accept still moves control (H205). Unknown never acts: no track, no runway end, no fact → false.
//   null                 met at once: a route without `controlAt` moves control at the accept (DES §6.4)
//   'CHECK_IN'           the frequency fact ON_FREQUENCY at the receiving Position, or the route's frequency `stays`;
//                        to an outside agency, the frequency SENT or ON_FREQUENCY to it (nobody there confirms)
//   'IN_AIRSPACE'        lookups.inAirspace(flight, receiving Position)
//   'AIRBORNE'           surface AIRBORNE
//   'RELEASE_GRANTED'    clearance RELEASED
//   { atFix }            the track passed the fix
//   { atAltFt }          the track reached it from the side it was on at agreement (altAtAgree), or is within 300 ft
//   { atTime }           ctx.now ≥ atTime
//   { onFinalNm }        track.finalNm(end) ≤ n, end = the cleared approach's runway end, else the surface's

const WORDS = Object.freeze(['CHECK_IN', 'IN_AIRSPACE', 'AIRBORNE', 'RELEASE_GRANTED']);
const NEAR_FT = 300;

const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** Why `t` is not a trigger (null allowed), or null. */
function triggerProblem(t) {
  if (t === null || WORDS.includes(t)) return null;
  if (!isPlain(t)) return `trigger ${JSON.stringify(t)} is not one of ${WORDS.join(' ')} or an object`;
  const keys = Object.keys(t);
  if (keys.length !== 1) return `trigger ${JSON.stringify(t)} names more or less than one condition`;
  const [k] = keys;
  const v = t[k];
  if (k === 'atFix') return typeof v === 'string' && v ? null : 'atFix is not a fix';
  if (k === 'atAltFt' || k === 'atTime') return Number.isFinite(v) ? null : `${k} is not a number`;
  if (k === 'onFinalNm') return Number.isFinite(v) && v > 0 ? null : 'onFinalNm is not a distance';
  return `unknown trigger ${k}`;
}

const stateOf = (flight, fact) => flight.facts[fact]?.state ?? null;

function checkedIn(flight, v) {
  if (v.route?.frequency === 'stays') return true;
  const freq = flight.facts.frequency;
  if (!freq) return false;
  if (v.receiving.position) return freq.state === 'ON_FREQUENCY' && freq.values.position === v.receiving.position;
  return ['SENT', 'ON_FREQUENCY'].includes(freq.state) && freq.values.outside === v.receiving.outside;
}

function altitudeReached(target, from, altFt) {
  if (!Number.isFinite(altFt)) return false;
  if (Math.abs(altFt - target) <= NEAR_FT) return true;
  if (!Number.isFinite(from)) return false;
  return from <= target ? altFt >= target : altFt <= target;
}

function onFinal(flight, n, track) {
  const end = flight.facts.lateral?.values?.approach?.runwayEnd ?? flight.facts.surface?.values?.runwayEnd ?? null;
  if (!end || typeof track.finalNm !== 'function') return false;
  const nm = track.finalNm(end);
  return Number.isFinite(nm) && nm <= n;
}

/**
 * A time, fix or altitude reached: a trigger's, or the `at` of a frequency change (2-1-17 b 3).
 * @param {{ atTime } | { atFix } | { atAltFt }} t
 * @param {{ now: number, track: object|null, fromAltFt?: number|null }} d fromAltFt: how high the flight was when it was agreed
 */
function conditionMet(t, { now, track, fromAltFt = null }) {
  if (Object.hasOwn(t, 'atTime')) return now >= t.atTime;
  if (!track) return false;
  if (Object.hasOwn(t, 'atFix')) return typeof track.passed === 'function' && track.passed(t.atFix) === true;
  return Object.hasOwn(t, 'atAltFt') && altitudeReached(t.atAltFt, fromAltFt, track.altFt);
}

/**
 * @param {object} flight a Flight whose control is TRANSFER_AGREED (any other state: false)
 * @param {{ now: number, lookups: object }} ctx
 * @returns {boolean}
 */
function triggerMet(flight, ctx) {
  const control = flight.facts.control;
  if (!control || control.state !== 'TRANSFER_AGREED') return false;
  const v = control.values;
  const t = v.trigger;
  if (t === null) return true;
  if (t === 'CHECK_IN') return checkedIn(flight, v);
  if (t === 'IN_AIRSPACE') return Boolean(v.receiving.position) && ctx.lookups.inAirspace(flight.id, v.receiving.position) === true;
  if (t === 'AIRBORNE') return stateOf(flight, 'surface') === 'AIRBORNE';
  if (t === 'RELEASE_GRANTED') return stateOf(flight, 'clearance') === 'RELEASED';
  if (!isPlain(t)) return false;
  const track = ctx.lookups.track(flight.id);
  if (Object.hasOwn(t, 'onFinalNm')) return track ? onFinal(flight, t.onFinalNm, track) : false;
  return conditionMet(t, { now: ctx.now, track, fromAltFt: v.altAtAgree });
}

module.exports = { TRIGGER_WORDS: WORDS, triggerProblem, conditionMet, triggerMet };
