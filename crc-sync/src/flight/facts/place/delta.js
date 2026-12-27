'use strict';

// delta, a place fact of a ship: everybody waiting waits so many minutes longer (CV NATOPS 6.4.9; state page machine L).
// Marshal gives it; in Case I the jets wait overhead and the Air Boss does. Even minutes, at least four; a second one is
// longer than the first. The world clears it when the recovery is over (effects/rows-ship.js).

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { LIMITS } = require('../../ship/limits.js');

const { min, max } = LIMITS.deltaMin;
const isDelta = (n) => Number.isInteger(n) && n >= min && n <= max && n % 2 === 0;

function give(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['minutes'] });
  if (bad) return bad;
  if (!isDelta(args.minutes)) return refuse('BAD_ARGS', { detail: `a Delta is an even number of minutes, ${min} to ${max}` });
  const isCaseOne = ctx.world.places[ctx.subjectId]?.facts.flyingCase?.state === 'CASE_1';
  if (!isCaseOne && ctx.hat !== null && ctx.lookups.roleOf(ctx.hat) === ROLES.CV_PRIFLY) {
    return refuse('NOT_WRITER', { detail: `${ROLES.CV_MARSHAL} gives the Delta in Case II and III` });
  }
  if (fact.state === 'DELTA' && args.minutes <= fact.values.minutes) return refuse('BAD_TRANSITION', { detail: `Delta ${fact.values.minutes} is in force: a longer one` });
  return { state: 'DELTA', values: { minutes: args.minutes } };
}

function clear(fact, args) {
  const bad = checkArgs(args);
  if (bad) return bad;
  return fact.state === 'NONE' ? refuse('BAD_TRANSITION', { detail: 'no Delta' }) : { state: 'NONE', values: { minutes: null } };
}

module.exports = defineFact({
  name: 'delta',
  placeKinds: ['ship'],
  states: ['NONE', 'DELTA'],
  initial: () => ({ state: 'NONE', values: { minutes: null } }),
  transitions: { give, clear },
  writers: { give: [{ by: 'shipRole', role: ROLES.CV_MARSHAL }, { by: 'shipRole', role: ROLES.CV_PRIFLY }], clear: { by: 'world' } },
  cites: { give: 'CV NATOPS 6.4.9', clear: 'CV NATOPS 6.4.9' },
  persist: {
    version: 1,
    check({ state, values }) {
      if (Object.keys(values).join() !== 'minutes') return 'delta carries exactly { minutes }';
      return (state === 'NONE' ? values.minutes === null : isDelta(values.minutes)) ? null : `delta ${state} ${values.minutes}`;
    },
  },
});
