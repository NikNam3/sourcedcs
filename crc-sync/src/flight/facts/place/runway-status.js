'use strict';

// runwayStatus, a place fact of one physical runway (`placeKind: 'runway'`, `values.ends` on the place; questions.md
// Q22, docs/wip/DES-STATE-MODEL.md §5.10). Status belongs to the pavement: runway works close it in both directions.
// States and edges are today's machine (src/efsp/runway-status.js LEGAL_TRANSITIONS, ADR 0061, ADR 0068, EFSP guide
// §9.7 rules 1-2), copied, not required: the flight machines are pure. The tower owns the runway (ADR 0061), so the
// writer is the runway owner.
//
// Two edges are absent ON PURPOSE, and each absence is a rule:
//   - SUSPENDED_WORKS -> OPEN. That missing edge IS rule 2 ("resumption MUST require an explicit inspection-complete
//     action"), enforced by the table rather than by a check somebody can forget.
//   - SUSPENDED_* -> CLOSED. With it, suspend -> close -> open would reopen a re-rigged runway without an inspection:
//     rule 2 through a side door.
// OPEN -> SUSPENDED_INSPECTION is the runway change's step (the new direction is inspected before it is used,
// decisions.md Q29). Setting the status it already has is not an edge either (BAD_TRANSITION).

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');

const STATES = ['OPEN', 'CLOSED', 'SUSPENDED_WORKS', 'SUSPENDED_INSPECTION'];
const LEGAL = Object.freeze({
  OPEN: ['CLOSED', 'SUSPENDED_WORKS', 'SUSPENDED_INSPECTION'],
  CLOSED: ['OPEN'],
  SUSPENDED_WORKS: ['SUSPENDED_INSPECTION'],
  SUSPENDED_INSPECTION: ['OPEN'],
});
const CITE = 'local (ADR 0061, ADR 0068; EFSP guide §9.7 rules 1-2)';

function set(fact, args) {
  const bad = checkArgs(args, { required: ['status'] });
  if (bad) return bad;
  if (!STATES.includes(args.status)) return refuse('BAD_ARGS', { detail: `unknown status ${args.status}` });
  if (!LEGAL[fact.state].includes(args.status)) return refuse('BAD_TRANSITION', { detail: `${fact.state} -> ${args.status}` });
  return { state: args.status, values: {} };
}

module.exports = defineFact({
  name: 'runwayStatus',
  placeKinds: ['runway'],
  states: STATES,
  initial: () => ({ state: 'OPEN', values: {} }),
  transitions: { set },
  writers: { set: { by: 'runwayOwner' } },
  cites: { set: CITE },
  persist: {
    version: 1,
    check: (next) => (Object.keys(next.values).length === 0 ? null : 'runwayStatus carries no values'),
  },
});
