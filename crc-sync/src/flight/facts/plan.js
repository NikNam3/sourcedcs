'use strict';

// The flight plan's status (docs/wip/DES-STATE-MODEL.md §5.2 plan; STATE-MODEL-PLAN-S1 Task 4). FILED from the SOT
// (posting, or adoption, H193), ACTIVE on the first IFR clearance, CLOSED on landing at a towered field, AWAITING_CANCEL
// after communications release to a field without an operating tower (4-8-8, 4-2-10), CANCELLED when the cancel comes
// (AIM 5-1-15), PURGED when never activated (AIM 5-1-13). `values.planRef` is the one true link to the SOT plan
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

module.exports = defineFact({
  name: 'plan',
  states: STATES,
  initial: () => ({ state: 'NONE', values: { planRef: null, arrivalAt: null } }),
  transitions: {
    file: move(['NONE'], 'FILED', { required: ['planRef'] }, planRefOf),
    activate: move(['NONE', 'FILED'], 'ACTIVE'),
    awaitCancel: move(['ACTIVE'], 'AWAITING_CANCEL', { required: ['arrivalAt'] }, arrivalOf),
    close: move(['ACTIVE'], 'CLOSED'),
    cancel: move(['ACTIVE', 'AWAITING_CANCEL'], 'CANCELLED'),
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
    activate: 'DES §5.2 plan (first IFR clearance)',
    awaitCancel: '4-8-8, 4-2-10',
    close: 'DES §5.2 plan (landing at a towered field)',
    cancel: 'AIM 5-1-15',
    purge: 'AIM 5-1-13',
  },
  persist: {
    version: 1,
    check: ({ values: v }) => firstProblem(keysProblem(v, ['planRef', 'arrivalAt']), textOrNull('planRef', v.planRef),
      numberOrNull('arrivalAt', v.arrivalAt)),
  },
});
