'use strict';

// flyingCase, a place fact of a ship: how jets come back and how they leave (CV NATOPS 4.2, 6.2 to 6.4, 5.13; state page
// machine K). The state is the recovery's Case; `launch` is the launch's, which may be better. The Air Boss sets both; the
// system may propose from the weather, and never sets one. A Case III launch goes with a Case III recovery only.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');

const CASES = Object.freeze([1, 2, 3]);
const stateOf = (n) => `CASE_${n}`;
const caseOf = (state) => Number(state.slice(-1));

function set(fact, args, both) {
  const bad = checkArgs(args, { required: ['case'] });
  if (bad) return bad;
  if (!CASES.includes(args.case)) return refuse('BAD_ARGS', { detail: 'the Case is 1, 2 or 3' });
  const { recovery, launch } = both(args.case);
  if (launch === 3 && recovery !== 3) return refuse('CASES_DO_NOT_MATCH', { detail: 'a Case III launch goes with a Case III recovery only' });
  return { state: stateOf(recovery), values: { launch } };
}

const recovery = (fact, args) => set(fact, args, (n) => ({ recovery: n, launch: fact.values.launch }));
const launch = (fact, args) => set(fact, args, (n) => ({ recovery: caseOf(fact.state), launch: n }));

const PRIFLY = Object.freeze({ by: 'shipRole', role: ROLES.CV_PRIFLY });

module.exports = defineFact({
  name: 'flyingCase',
  placeKinds: ['ship'],
  states: CASES.map(stateOf),
  initial: () => ({ state: stateOf(1), values: { launch: 1 } }),
  transitions: { recovery, launch },
  writers: { recovery: PRIFLY, launch: PRIFLY },
  cites: { recovery: 'CV NATOPS 4.2, 6.2 to 6.4', launch: 'CV NATOPS 4.2, 5.13' },
  persist: {
    version: 1,
    check({ state, values }) {
      if (Object.keys(values).join() !== 'launch' || !CASES.includes(values.launch)) return 'flyingCase carries exactly { launch }';
      return values.launch === 3 && caseOf(state) !== 3 ? 'a Case III launch without a Case III recovery' : null;
    },
  },
});
