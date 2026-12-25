'use strict';

// Radar identification (docs/wip/DES-STATE-MODEL.md §5.2 radarId; STATE-MODEL-PLAN-S1 Task 7; questions.md Q16).
// IDENTIFIED by a Position's "radar contact" (5-3-7 a), CONTACT_LOST from the track (5-3-7 b), back by re-correlation
// (local), TERMINATED by "radar service terminated" or automatically (5-1-9 a, b), handed to the receiving Position
// with a handoff (5-4-5). Values: identifiedBy.

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { keysProblem, textOrNull, firstProblem } = require('./values-check.js');

const STATES = ['NONE', 'IDENTIFIED', 'CONTACT_LOST', 'TERMINATED'];

/** A transition that needs no args, from `from` to `state`, identifiedBy from `by(fact, ctx)`. */
const step = (from, state, by) => (fact, args, ctx) => {
  const bad = checkArgs(args, {});
  if (bad) return bad;
  if (!from.includes(fact.state)) return refuse('BAD_TRANSITION', { detail: `${state} from ${fact.state}` });
  return { state, values: { identifiedBy: by(fact, ctx) } };
};
const keep = (fact) => fact.values.identifiedBy;

module.exports = defineFact({
  name: 'radarId',
  states: STATES,
  initial: () => ({ state: 'NONE', values: { identifiedBy: null } }),
  transitions: {
    identify(fact, args, ctx) {
      if (!ctx.hat) return refuse('BAD_ARGS', { detail: 'identified by a Position: no hat' });
      return step(['NONE', 'TERMINATED', 'CONTACT_LOST'], 'IDENTIFIED', () => ctx.hat)(fact, args, ctx);
    },
    lost: step(['IDENTIFIED'], 'CONTACT_LOST', keep),
    regained: step(['CONTACT_LOST'], 'IDENTIFIED', keep),
    terminate: step(['NONE', 'IDENTIFIED', 'CONTACT_LOST'], 'TERMINATED', () => null),
    handedTo(fact, args, ctx) {
      const bad = checkArgs(args, { required: ['position'] });
      if (bad) return bad;
      if (fact.state !== 'IDENTIFIED') return refuse('BAD_TRANSITION', { detail: `handedTo from ${fact.state}` });
      if (!ctx.lookups.isPosition(args.position)) return refuse('UNKNOWN_POSITION', { detail: String(args.position) });
      return { state: 'IDENTIFIED', values: { identifiedBy: args.position } };
    },
  },
  writers: {
    identify: { by: 'anyPosition' },
    lost: { by: 'world' },
    regained: { by: 'world' },
    terminate: [{ by: 'controlHolder' }, { by: 'world' }],
    handedTo: { by: 'world' },
  },
  cites: {
    identify: '5-3-7 a 1, a 2',
    lost: '5-3-7 b',
    regained: '5-3-3 d (en route automation; an approach or a tower re-identifies with identify, 5-3-4 a, 5-3-7 a 2)',
    terminate: '5-1-9 a, b',
    handedTo: '5-4-5',
  },
  pilot: { identify: 'NOTHING', lost: 'NOTHING', regained: 'NOTHING', terminate: 'NOTHING', handedTo: 'NOTHING' },
  persist: {
    version: 1,
    check: ({ values: v }) => firstProblem(keysProblem(v, ['identifiedBy']), textOrNull('identifiedBy', v.identifiedBy)),
  },
});
