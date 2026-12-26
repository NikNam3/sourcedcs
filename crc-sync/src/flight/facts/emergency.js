'use strict';

// Emergencies (docs/wip/DES-STATE-MODEL.md §5.2 emergency; STATE-MODEL-PLAN-S1 Task 4). Declared by the pilot or
// facility personnel (10-2-5 a, 10-1-1 c), or by an emergency transponder code (10-2-5 e; 7700: 5-2-3; 7500: 5-2-5,
// 10-2-6), or at once when radar and comms are lost together (10-2-5 b, 10-3-1 b). Minimum fuel is not an emergency but travels with the flight
// (2-1-8, 2-3-4). 7600 is lost communications (5-2-4): the frequency fact's `lost { cause: '7600' }`, never this
// fact's, so `squawk 7600` is refused here (mid review B6: no empty change). Values: `cause` (a code, 'lostContact' or
// null) and `declaredBy`.

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { keysProblem, oneOfOrNull, firstProblem } = require('./values-check.js');

const STATES = ['NORMAL', 'MINIMUM_FUEL', 'URGENCY', 'DISTRESS'];
const LEVELS = ['URGENCY', 'DISTRESS'];
const DECLARERS = ['pilot', 'personnel'];
const DECLARED_BY = ['pilot', 'personnel', 'transponder', 'system'];
const DISTRESS_CODES = ['7700', '7500'];
const LOST_COMMS_CODE = '7600';
const CAUSES = [...DISTRESS_CODES, 'lostContact'];

const NORMAL = Object.freeze({ cause: null, declaredBy: null });
const to = (state, cause, declaredBy) => ({ state, values: { cause, declaredBy } });

module.exports = defineFact({
  name: 'emergency',
  states: STATES,
  initial: () => ({ state: 'NORMAL', values: { ...NORMAL } }),
  transitions: {
    minimumFuel(fact, args) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      if (fact.state !== 'NORMAL') return refuse('BAD_TRANSITION', { detail: `minimum fuel from ${fact.state}` });
      return to('MINIMUM_FUEL', null, 'pilot');
    },
    declare(fact, args) {
      const bad = checkArgs(args, { required: ['level', 'by'] });
      if (bad) return bad;
      if (!LEVELS.includes(args.level)) return refuse('BAD_ARGS', { detail: `unknown level ${args.level}` });
      if (!DECLARERS.includes(args.by)) return refuse('BAD_ARGS', { detail: `unknown declarer ${args.by}` });
      return to(args.level, null, args.by);
    },
    squawk(fact, args) {
      const bad = checkArgs(args, { required: ['code'] });
      if (bad) return bad;
      if (args.code === LOST_COMMS_CODE) return refuse('BAD_ARGS', { detail: '7600 is lost communications: frequency lost (5-2-4)' });
      if (!DISTRESS_CODES.includes(args.code)) return refuse('BAD_ARGS', { detail: `not an emergency code: ${args.code}` });
      return to('DISTRESS', args.code, 'transponder');
    },
    lostContact(fact, args) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      if (fact.state === 'DISTRESS') return refuse('BAD_TRANSITION', { detail: 'already DISTRESS' });
      return to('DISTRESS', 'lostContact', 'system');
    },
    end(fact, args) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      if (fact.state === 'NORMAL') return refuse('BAD_TRANSITION', { detail: 'already NORMAL' });
      return { state: 'NORMAL', values: { ...NORMAL } };
    },
  },
  writers: {
    minimumFuel: { by: 'anyPosition' },
    declare: { by: 'anyPosition' },
    squawk: { by: 'world' },
    lostContact: { by: 'world' },
    end: { by: 'anyPosition' },
  },
  cites: {
    minimumFuel: '2-1-8, 2-3-4',
    declare: '10-2-5 a, 10-1-1 c',
    squawk: '10-2-5 e; 7700: 5-2-3; 7500: 5-2-5, 10-2-6',
    lostContact: '10-2-5 b, 10-3-1 b',
    end: '10-1-1',
  },
  pilot: { minimumFuel: 'NOTHING', declare: 'NOTHING', squawk: 'NOTHING', lostContact: 'NOTHING', end: 'NOTHING' },
  persist: {
    version: 1,
    check: ({ values: v }) => firstProblem(keysProblem(v, ['cause', 'declaredBy']), oneOfOrNull('cause', v.cause, CAUSES),
      oneOfOrNull('declaredBy', v.declaredBy, DECLARED_BY)),
  },
});
