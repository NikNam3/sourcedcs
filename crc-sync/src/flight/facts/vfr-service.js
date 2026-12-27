'use strict';

// The service a VFR flight gets (docs/wip/DES-STATE-MODEL.md §5.2 vfrService; STATE-MODEL-PLAN-S1 Task 4): on
// request, always revocable (AIM 4-1-15); RADAR SERVICE TERMINATED (5-1-9 a) or automatic (5-1-9 b, Task 13's
// effects). Terminating service does not end the record. "Remain outside and stand by" (3-1-13, 7-8-4) is a value:
// comms established, entry not approved; `mayEnter` lifts it, as a service does and the controller's ENT (effect row 35).

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { subjectFlight } = require('../read-subject.js');
const { codeOf } = require('../world-reads.js');
const { keysProblem, textOrNull } = require('./values-check.js');

// `code`: flight following is given with a discrete beacon code when the flight has none, and that code goes with it (the pilot is told to
// squawk VFR). `lookups.freeCode` names one; the store records who took it.

const SERVICES = ['FLIGHT_FOLLOWING', 'TOWER'];
const STATES = ['NONE', ...SERVICES];

module.exports = defineFact({
  name: 'vfrService',
  states: STATES,
  initial: () => ({ state: 'NONE', values: { remainOutside: false, code: null } }),
  transitions: {
    provide(fact, args, ctx) {
      const bad = checkArgs(args, { required: ['service'] });
      if (bad) return bad;
      if (!SERVICES.includes(args.service)) return refuse('BAD_ARGS', { detail: `unknown service ${args.service}` });
      const flight = subjectFlight(ctx);
      const needs = args.service === 'FLIGHT_FOLLOWING' && flight !== null && codeOf(flight) === null;
      return { state: args.service, values: { remainOutside: false, code: needs ? ctx.lookups.freeCode?.() ?? null : fact.values.code } };
    },
    terminate(fact, args) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      if (fact.state === 'NONE') return refuse('BAD_TRANSITION', { detail: 'no service to terminate' });
      return { state: 'NONE', values: { remainOutside: false, code: null } };
    },
    remainOutside(fact, args) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      if (fact.values.remainOutside) return refuse('BAD_TRANSITION', { detail: 'already told to remain outside' });
      return { state: fact.state, values: { ...fact.values, remainOutside: true } };
    },
    mayEnter(fact, args) {
      const bad = checkArgs(args, {});
      if (bad) return bad;
      if (!fact.values.remainOutside) return refuse('BAD_TRANSITION', { detail: 'not told to remain outside' });
      return { state: fact.state, values: { ...fact.values, remainOutside: false } };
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
    version: 2,
    migrate: { 1: ({ state, values }) => ({ state, values: { ...values, code: null } }) },
    check: ({ values: v }) => keysProblem(v, ['remainOutside', 'code']) ?? textOrNull('code', v.code)
      ?? (typeof v.remainOutside === 'boolean' ? null : 'remainOutside is not a boolean'),
  },
});
