'use strict';

// lateral: where a flight is cleared to go (docs/wip/DES-STATE-MODEL.md §5.2 lateral; STATE-MODEL-PLAN-S1 Task 3).
//   values { route: string[], instruction, sid, heading, fix, hold, approach }
//   route        the ROUTE block's cleared route (H195), kept behind a DIRECT, a vector, a hold or an approach
//   sid          the departure procedure; a vector keeps it (cancelling it is the effect's job, Task 13 row 1: cancelSid)
//   instruction  what was said last, `{ kind, ...args }`; null after a new route or "resume own navigation"
//   heading      VECTORED only: 1-360 or 'RH' (runway heading), null after "cancel approach clearance"
//   fix          DIRECT only: the off-route fix
//   hold         HOLDING only: { fix, dir, legNm, legMin, turns, efc, noDelay, via } (lateral-args.js)
//   approach     APPROACH_CLEARED, and kept through MISSED_APPROACH and CLIMB_OUT: { type, start, runwayEnd, straightIn,
//                circling, sidestep, maintainUntilEstablished,
//                joins }, `joins` what it was doing when cleared, the way it joins the approach (lateral-args.js joinsFrom)
// Climb-out instructions (4-8-12) are given before the final descent for what follows a low approach or a touch-and-go:
// they stand beside the approach, as the `instruction` of APPROACH_CLEARED, and the flight stays an arrival on it (a missed
// approach, a go-around, the cancelled clearance). Past the threshold it is a departure and flies them: CLIMB_OUT.
// A value belongs to its state: entering another state clears it, except route, sid and (into MISSED_APPROACH and
// CLIMB_OUT) the approach. Rulings: questions.md Q8 (cancelSid; a vector off a SID with CLIMB_VIA and no top altitude
// must carry `alt`, 4-3-2 c 1 (a)), Q9 (hold: an EFC or "no delay expected"), Q4 (re-entry, strict args).

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { subjectFact } = require('../read-subject.js');
const { GROUND } = require('./surface-values.js');
const { trimTo, routeRefusal } = require('./lateral-route.js');
const { saysHow } = require('../approach-path.js');
const { forItsField, whileLanding } = require('../pilot-word.js');
const { CHART_APPROACHES, holdOf, approachOf, joinsFrom, storedProblem } = require('./lateral-args.js');
const { keysProblem, sameValues } = require('./values-check.js');

const STATES = ['ROUTE', 'DIRECT', 'VECTORED', 'HOLDING', 'APPROACH_CLEARED', 'MISSED_APPROACH', 'CLIMB_OUT'];
const KEYS = ['route', 'instruction', 'sid', 'heading', 'fix', 'hold', 'approach'];
const WITH_APPROACH = ['APPROACH_CLEARED', 'MISSED_APPROACH', 'CLIMB_OUT'];
const ctl = { by: 'controlHolder' };
const ctlOrWorld = [ctl, { by: 'world' }];

const isAlt = (n) => Number.isInteger(n) && n >= 1 && n <= 999;
const isHeading = (n) => Number.isInteger(n) && n >= 1 && n <= 360;
const bad = (detail) => refuse('BAD_ARGS', { detail });
const wrongState = (fact, kind) => refuse('BAD_TRANSITION', { detail: `${kind} from ${fact.state}` });

/** The next fact: the route and SID carried, every state-bound value cleared unless `set` gives it. */
function next(fact, state, set) {
  return { state, values: { route: fact.values.route, sid: fact.values.sid, instruction: null, heading: null, fix: null,
    hold: null, approach: null, ...set } };
}

/** 4-3-2 c 1 (a): a vector off a SID cancels it, and "IFR aircraft must be assigned an altitude" (questions.md Q8). */
function needsAltitude(fact, args, ctx) {
  if (args.alt !== undefined || !fact.values.sid) return null;
  const vertical = subjectFact(ctx, 'vertical');
  if (!vertical || vertical.state !== 'CLIMB_VIA' || vertical.values.alt !== null) return null;
  return bad('assign an altitude (4-3-2 c 1 a)');
}

function route(fact, args, ctx) {
  const refusal = checkArgs(args, { required: ['route'], optional: ['sid'] }) || routeRefusal(args.route, ctx.lookups);
  if (refusal) return refusal;
  if (args.sid !== undefined && args.sid !== null && (typeof args.sid !== 'string' || !args.sid)) return bad('sid');
  return { state: 'ROUTE', values: { ...next(fact, 'ROUTE', {}).values, route: [...args.route], sid: args.sid ?? null } };
}

function direct(fact, args, ctx) {
  const refusal = checkArgs(args, { required: ['fix'] });
  if (refusal) return refusal;
  // An airport is a direct's target too ("proceed direct Incirlik", 4-4-6), not a fix of the route: it never trims it.
  const known = typeof args.fix === 'string' && (ctx.lookups.isFix(args.fix) || ctx.lookups.isAirport?.(args.fix) === true);
  if (!known) return refuse('UNKNOWN_FIX', { detail: String(args.fix) });
  const instruction = { kind: 'direct', fix: args.fix };
  const trimmed = trimTo(fact.values.route, args.fix);
  return trimmed ? next({ ...fact, values: { ...fact.values, route: trimmed } }, 'ROUTE', { instruction })
    : next(fact, 'DIRECT', { fix: args.fix, instruction });
}

function heading(fact, args, ctx) {
  const refusal = checkArgs(args, { required: ['heading'], optional: ['turn', 'alt'] });
  if (refusal) return refusal;
  const turn = args.turn ?? null;
  if (!isHeading(args.heading)) return bad('heading is 1-360');
  if (![null, 'L', 'R'].includes(turn)) return bad(`turn ${turn}`);
  if (args.alt !== undefined && !isAlt(args.alt)) return bad('alt');
  return needsAltitude(fact, args, ctx)
    || next(fact, 'VECTORED', { heading: args.heading, instruction: { kind: 'heading', heading: args.heading, turn, alt: args.alt ?? null } });
}

function runwayHeading(fact, args, ctx) {
  const refusal = checkArgs(args, { optional: ['alt'] });
  if (refusal) return refusal;
  if (args.alt !== undefined && !isAlt(args.alt)) return bad('alt');
  const refused = needsAltitude(fact, args, ctx);
  if (refused) return refused;
  const made = next(fact, 'VECTORED', { heading: 'RH', instruction: { kind: 'runwayHeading', alt: args.alt ?? null } });
  // Q4 a: a bare RH while already on runway heading changes nothing, so it is not a new instruction
  if (Object.keys(args).length === 0 && fact.state === 'VECTORED' && sameValues(made.values, fact.values)) {
    return refuse('BAD_TRANSITION', { detail: 'already on runway heading' });
  }
  return made;
}

function resume(fact, args) {
  const refusal = checkArgs(args, {});
  if (refusal) return refusal;
  if (fact.state === 'HOLDING') return refuse('IN_A_HOLD');
  return ['VECTORED', 'DIRECT'].includes(fact.state) ? next(fact, 'ROUTE', {}) : wrongState(fact, 'resume');
}

function hold(fact, args, ctx) {
  const value = holdOf(args, ctx.lookups);
  if (value.refusal) return value;
  // An EFC is when the flight is expected to leave the fix: a time still to come (4-6-1 c; final review 1 #8).
  if (value.efc !== null && Number.isFinite(ctx.now) && value.efc <= ctx.now) return bad('the EFC has passed (4-6-1 c)');
  return next(fact, 'HOLDING', { hold: value, instruction: { kind: 'hold', ...args } });
}

function approach(fact, args, ctx) {
  // An approach is cleared to an aircraft in flight (4-8-1): on the ground it is said to nobody yet.
  if (GROUND.includes(subjectFact(ctx, 'surface')?.state)) return refuse('BAD_TRANSITION', { detail: 'on the ground: an approach is cleared in flight (4-8-1)' });
  const value = approachOf(args, ctx.lookups);
  return value.refusal ? value : next(fact, 'APPROACH_CLEARED', { approach: { ...value, joins: joinsFrom(fact) }, instruction: { kind: 'approach', ...args } });
}

/** A kind from APPROACH_CLEARED only: cancelApproach (-> VECTORED, approach gone), missed, climbOut (both keep the approach). */
function fromApproach(kind, state, { text = false } = {}) {
  return (fact, args) => {
    const refusal = checkArgs(args, text ? { required: ['text'] } : {});
    if (refusal) return refusal;
    if (text && (typeof args.text !== 'string' || !args.text.trim())) return bad('climb-out instructions are text');
    if (fact.state !== 'APPROACH_CLEARED') return wrongState(fact, kind);
    const keep = state === 'VECTORED' ? {} : { approach: fact.values.approach };
    return next(fact, state, { ...keep, instruction: { kind, ...args } });
  };
}

/** Past the threshold (4-8-12; effect row 37): the climb-out instructions given before are what it flies now. */
function flyClimbOut(fact, args) {
  const refusal = checkArgs(args, {});
  if (refusal) return refusal;
  const { approach: cleared, instruction } = fact.values;
  if (fact.state !== 'APPROACH_CLEARED' || instruction?.kind !== 'climbOut') return wrongState(fact, 'flyClimbOut');
  return next(fact, 'CLIMB_OUT', { approach: cleared, instruction });
}

function cancelSid(fact, args) {
  const refusal = checkArgs(args, {});
  if (refusal) return refusal;
  if (fact.values.sid === null) return refuse('BAD_TRANSITION', { detail: 'no SID to cancel' });
  return { state: fact.state, values: { ...fact.values, sid: null } };
}

/** What an approach clearance lacks for a simulated pilot: its chart, or which start of it (4-8-1 a 1 b). */
function pilotRefusal(kind, args, flight, lookups) {
  if (kind !== 'approach') return null;
  const procedure = lookups.procedure(args.type, args.runwayEnd);
  const detail = `${args.type} ${args.runwayEnd.split('/')[1]}`;
  if (!procedure) return refuse('NO_CHART', { detail });
  if (lookups.aircraft(flight.id)?.refusedEnds?.includes(args.runwayEnd)) return refuse('UNABLE_RUNWAY', { detail: args.runwayEnd.split('/')[1], runwayEnd: args.runwayEnd });
  const { lateral } = flight.facts;
  const approach = { start: args.start ?? null, joins: joinsFrom(lateral) };
  return saysHow({ approach, route: lateral.values.route }, procedure) ? null : refuse('SAY_HI_OR_LO', { detail });
}

/** The stored shape (DES §5.9): every key, and each state-bound value present in its state only. */
function check({ state, values: v }) {
  const keys = keysProblem(v, KEYS);
  if (keys) return keys;
  if (!Array.isArray(v.route) || !v.route.every(n => typeof n === 'string' && n)) return 'route';
  if (v.sid !== null && (typeof v.sid !== 'string' || !v.sid)) return 'sid';
  if (v.instruction !== null && (typeof v.instruction !== 'object' || typeof v.instruction.kind !== 'string')) return 'instruction';
  if (state === 'VECTORED' ? !(v.heading === null || v.heading === 'RH' || isHeading(v.heading)) : v.heading !== null) return 'heading';
  if (state === 'DIRECT' ? typeof v.fix !== 'string' || !v.fix : v.fix !== null) return 'fix';
  if (state === 'HOLDING' ? v.hold === null || storedProblem('hold', v.hold) : v.hold !== null) return 'hold';
  if (WITH_APPROACH.includes(state) ? v.approach === null || storedProblem('approach', v.approach) : v.approach !== null) return 'approach';
  return null;
}

module.exports = defineFact({
  name: 'lateral',
  states: STATES,
  initial: () => ({ state: 'ROUTE', values: { route: [], instruction: null, sid: null, heading: null, fix: null, hold: null,
    approach: null } }),
  transitions: {
    route, direct, heading, runwayHeading, resume, hold, approach,
    cancelApproach: fromApproach('cancelApproach', 'VECTORED'),
    missed: fromApproach('missed', 'MISSED_APPROACH'),
    climbOut: fromApproach('climbOut', 'APPROACH_CLEARED', { text: true }),
    flyClimbOut,
    cancelSid,
  },
  writers: {
    route: ctl, direct: ctl, heading: ctl, runwayHeading: ctl, resume: ctl, hold: ctl,
    approach: ctl, cancelApproach: ctl, missed: ctlOrWorld, climbOut: ctl, flyClimbOut: { by: 'world' }, cancelSid: { by: 'world' },
  },
  cites: {
    route: '4-2-1, 4-4-1',
    direct: '4-4-6 (DES §5.2 lateral)',
    heading: '5-6-1, 5-6-2; 4-3-2 c 1 (a)',
    runwayHeading: 'TBL 2-3-12 RH; 4-3-2 c 1 (a)',
    resume: 'P/CG RESUME OWN NAVIGATION',
    hold: '4-6-1, 4-6-4, TBL 2-3-11 H',
    approach: '4-8-1, 4-8-6, 4-8-7, 7-4-1; a radar approach (PA, SA) is announced, not cleared: 5-10-2 b 1, 5-9-4 c',
    cancelApproach: '4-8-1 (cancel approach clearance)',
    missed: 'AIM 5-4-21, TBL 2-3-12 MA',
    climbOut: '4-8-12',
    flyClimbOut: '4-8-12 (past the landing threshold a departing aircraft)',
    cancelSid: '4-3-2 c 1 (a)',
  },
  pilot: {
    route: 'FLIES', direct: 'FLIES', heading: 'FLIES', runwayHeading: 'FLIES', resume: 'FLIES', hold: 'FLIES',
    cancelSid: 'NOTHING', flyClimbOut: 'NOTHING',
    approach: forItsField('FLIES', (a) => CHART_APPROACHES.includes(a.type) && !a.circling && !a.sidestep),
    cancelApproach: whileLanding('FLIES'), missed: whileLanding('FLIES'), climbOut: 'CANNOT',
  },
  pilotRefusal,
  persist: {
    version: 2,
    check,
    // 1 -> 2 (ADR 0216): an approach says which procedure of its chart, HI or LO, and how it is joined
    migrate: { 1: (s) => (s.values.approach ? { ...s, values: { ...s.values, approach: { ...s.values.approach, start: null, joins: null } } } : s) },
  },
});
