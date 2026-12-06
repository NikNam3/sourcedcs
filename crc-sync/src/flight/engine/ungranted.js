'use strict';

// A relation whose request closes without a grant ends in the same item (STATE-MODEL-PLAN-S1 Task 14; carry.md and
// progress.md ruling M2; task-10-report.md ruling 6; DES §5.4, §5.5). Refused, withdrawn or void, a point-out was not
// approved and a participation not authorised: the relation would otherwise wait for an answer that never comes.
// One line per relation kind that asks (its module has requestFor): the state it waits in, and the step that ends it.
// The table is checked when this file loads: a relation that asks and has no line here stops the load.

const { RELATIONS } = require('../relations/index.js');
const { stepDerived } = require('./derive.js');

const UNGRANTED = Object.freeze({
  pointOut: Object.freeze({ waiting: 'PROPOSED', kind: 'end', args: Object.freeze({ reason: 'notApproved' }) }),
  airspaceParticipation: Object.freeze({ waiting: 'REQUESTED', kind: 'end', args: Object.freeze({ reason: 'NOT_AUTHORISED' }) }),
});
const CLOSED_WITHOUT_GRANT = Object.freeze(['REFUSED', 'WITHDRAWN', 'VOID']);
const ROW = 'M2 (DES §5.4: closed without a grant)';

for (const [kind, mod] of Object.entries(RELATIONS)) {
  if (mod.requestFor && !Object.hasOwn(UNGRANTED, kind)) throw new Error(`engine/ungranted.js: relation ${kind} asks, and nothing ends it when refused`);
}

/**
 * End the relation of `request` when it closed without a grant and the relation still waits for it.
 * @returns {object} the draft (unchanged when there is nothing to end) | Refusal
 */
function endUngranted(draft, request, env, depth) {
  if (!request.relation || !CLOSED_WITHOUT_GRANT.includes(request.state)) return draft;
  const how = Object.hasOwn(UNGRANTED, request.relation.kind) ? UNGRANTED[request.relation.kind] : null;
  const relation = draft.world.relations[request.relation.id];
  if (!how || !relation || relation.state !== how.waiting) return draft;
  const input = { source: 'effect', subjectId: request.subjectId, relation: relation.kind, relationId: relation.id,
    kind: how.kind, args: { ...how.args } };
  return stepDerived(draft, { row: ROW, input }, env, depth + 1);
}

module.exports = { UNGRANTED, endUngranted };
