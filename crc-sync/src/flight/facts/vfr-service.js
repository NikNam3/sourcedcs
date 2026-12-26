'use strict';

// The service a VFR flight gets (docs/wip/DES-STATE-MODEL.md §5.2 vfrService; STATE-MODEL-PLAN-S1 Task 4): on
// request, always revocable (AIM 4-1-15); RADAR SERVICE TERMINATED (5-1-9 a) or automatic (5-1-9 b, Task 13's
// effects). Terminating service does not end the record. "Remain outside and stand by" (3-1-13, 7-8-4) is a value:
// comms established, entry not approved; `mayEnter` lifts it, as a service does and the controller's ENT (effect row 35).

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { keysProblem } = require('./values-check.js');

const SERVICES = ['FLIGHT_FOLLOWING', 'TOWER'];
const STATES = ['NONE', ...SERVICES];

module.exports = defineFact({
  name: 'vfrService',
  states: STATES,
  initial: () => ({ state: 'NONE', values: { remainOutside: false } }),
  transitions: {
    provide(fact, args) {
      const bad = checkArgs(args, { required: ['service'] });
      if (bad) return bad;
      if (!SERVICES.includes(args.service)) return refuse('BAD_ARGS', { detail: `unknown service ${args.service}` });
      return { state: args.service, values: { remainOutside: false } };
    },
    terminate(fact, args) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      if (fact.state === 'NONE') return refuse('BAD_TRANSITION', { detail: 'no service to terminate' });
      return { state: 'NONE', values: { remainOutside: false } };
    },
    remainOutside(fact, args) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      if (fact.values.remainOutside) return refuse('BAD_TRANSITION', { detail: 'already told to remain outside' });
      return { state: fact.state, values: { remainOutside: true } };
    },
    mayEnter(fact, args) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      if (!fact.values.remainOutside) return refuse('BAD_TRANSITION', { detail: 'not told to remain outside' });
      return { state: fact.state, values: { remainOutside: false } };
    },
  },
  writers: {
    provide: { by: 'controlHolder' },
    terminate: [{ by: 'controlHolder' }, { by: 'world' }],
    remainOutside: { by: 'controlHolder' },
    mayEnter: { by: 'controlHolder' },
  },
  cites: {
    provide: 'AIM 4-1-15',
    terminate: '5-1-9 a, b',
    remainOutside: '3-1-13, 7-8-4',
    mayEnter: '7-9-2, 3-1-13, 7-8-4',
  },
  pilot: { terminate: 'NOTHING', mayEnter: 'NOTHING', provide: 'CANNOT', remainOutside: 'CANNOT' },
  persist: {
    version: 1,
    check: ({ values: v }) => keysProblem(v, ['remainOutside'])
      ?? (typeof v.remainOutside === 'boolean' ? null : 'remainOutside is not a boolean'),
  },
});
