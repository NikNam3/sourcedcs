'use strict';

// The flight plan's status (docs/wip/DES-STATE-MODEL.md §5.2 plan; STATE-MODEL-PLAN-S1 Task 4). FILED from the SOT
// (posting, or adoption, H193), ACTIVE on the first IFR clearance (with the plan a VFR flight adopts then, ADR 0191 §7),
// CLOSED on landing at a towered field, AWAITING_CANCEL after communications release to a field without an operating
// tower (4-8-8, 4-2-10), CANCELLED when the cancel comes (AIM 5-1-15; before the clearance too, ADR 0191 §7), PURGED
// when never activated (AIM 5-1-13). An ending record closes an ACTIVE or AWAITING_CANCEL plan (engine/end.js; local,
// DES §5.1; mid review R1 I5). `values.planRef` is the one true link to the SOT plan
// (questions.md Q10); Flight.planRef is only what newFlight was given.

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { keysProblem, textOrNull, numberOrNull, firstProblem } = require('./values-check.js');

const STATES = ['NONE', 'FILED', 'ACTIVE', 'AWAITING_CANCEL', 'CLOSED', 'CANCELLED', 'PURGED'];

/**
 * A transition from `from` states to `state`, `extra(args)` merged into the values.
 * @param {string[]} from
 * @param {string} state
 * @param {{ required?: string[] }} [argSpec]
 * @param {(args: object) => object|{ refusal: string }} [extra]
 */
function move(from, state, argSpec = {}, extra = () => ({})) {
  return (fact, args) => {
    const bad = checkArgs(args, argSpec);
    if (bad) return bad;
    if (!from.includes(fact.state)) return refuse('BAD_TRANSITION', { detail: `${state} from ${fact.state}` });
    const more = extra(args);
    if (more.refusal) return more;
    return { state, values: { ...fact.values, ...more } };
  };
}

const planRefOf = (args) => (typeof args.planRef === 'string' && args.planRef
  ? { planRef: args.planRef } : refuse('BAD_ARGS', { detail: 'planRef is not a non-empty string' }));
const arrivalOf = (args) => (Number.isFinite(args.arrivalAt)
  ? { arrivalAt: args.arrivalAt } : refuse('BAD_ARGS', { detail: 'arrivalAt is not a time' }));

/**
 * What each state carries (DES §5.9; final review 1 #6): FILED and PURGED a plan from the SOT (ACTIVE may have none: an
 * IFR clearance with no filed plan, effect row 11), AWAITING_CANCEL its arrival time, NONE nothing.
 */
function stateProblem(state, v) {
  if (state === 'NONE') return v.planRef === null && v.arrivalAt === null ? null : 'NONE with a plan';
  if (['FILED', 'PURGED'].includes(state) && v.planRef === null) return `${state} without a planRef`;
  if (state === 'AWAITING_CANCEL' && v.arrivalAt === null) return 'AWAITING_CANCEL without an arrival time';
  return null;
}

/**
 * activate: from NONE it may carry the plan a VFR flight adopts (H193; ADR 0191 §7, effect row 11); a FILED plan keeps
 * its own planRef.
 */
function activate(fact, args) {
  if (args && args.planRef !== undefined && fact.state !== 'NONE') return refuse('BAD_ARGS', { detail: 'a FILED plan keeps its planRef' });
  return move(['NONE', 'FILED'], 'ACTIVE', { optional: ['planRef'] }, (a) => (a.planRef === undefined ? {} : planRefOf(a)))(fact, args);
}

module.exports = defineFact({
  name: 'plan',
  states: STATES,
  initial: () => ({ state: 'NONE', values: { planRef: null, arrivalAt: null } }),
  transitions: {
    file: move(['NONE'], 'FILED', { required: ['planRef'] }, planRefOf),
    activate,
    awaitCancel: move(['ACTIVE'], 'AWAITING_CANCEL', { required: ['arrivalAt'] }, arrivalOf),
    close: move(['ACTIVE', 'AWAITING_CANCEL'], 'CLOSED'),
    cancel: move(['FILED', 'ACTIVE', 'AWAITING_CANCEL'], 'CANCELLED'),
    purge: move(['FILED'], 'PURGED'),
  },
  writers: {
    file: { by: 'world' },
    activate: { by: 'world' },
    awaitCancel: { by: 'world' },
    close: { by: 'world' },
    cancel: [{ by: 'anyPosition' }, { by: 'world' }],
    purge: { by: 'world' },
  },
  cites: {
    file: 'H193 (posting)',
    activate: 'DES §5.2 plan (first IFR clearance); with the plan a VFR flight adopts: H193 (ADR 0191 §7)',
    awaitCancel: '4-8-8, 4-2-10',
    close: 'DES §5.2 plan (landing at a towered field); from ACTIVE or AWAITING_CANCEL when the record ends: local (DES §5.1, AIM 5-1-15)',
    cancel: 'AIM 5-1-15 (FILED too: cancelled before the clearance, ADR 0191 §7)',
    purge: 'AIM 5-1-13',
  },
  pilot: { file: 'NOTHING', activate: 'NOTHING', awaitCancel: 'NOTHING', close: 'NOTHING', cancel: 'NOTHING', purge: 'NOTHING' },
  persist: {
    version: 1,
    check: ({ state, values: v }) => firstProblem(keysProblem(v, ['planRef', 'arrivalAt']), textOrNull('planRef', v.planRef),
      numberOrNull('arrivalAt', v.arrivalAt)) ?? stateProblem(state, v),
  },
});
