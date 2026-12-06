'use strict';

// Step 1 of the engine: answers (docs/wip/DES-STATE-MODEL.md §5.4; STATE-MODEL-PLAN-S1 Task 14; 2-1-18; questions.md
// Q12 a/b, Q26; carry.md M2).
//   matchingRequest  Q12 a: a controller's entry whose subject, fact (or relation) and kind are those of an open
//                    request addressed to the hat IS that request's grant, its args merged (REL V1210 grants the
//                    release request instead of moving the fact and voiding it); Q12 b: an entry of the fact's
//                    stand-by-with-delay kind (HOLD n on a release) IS its stand-by (requests.js answerFor). Two
//                    such requests: CHOOSE.
//   answerStep       the request's subject must be there and ACTIVE (step 2); answerRequest (requests.js); a grant's
//                    Input runs from step 5 with source 'grant', and its effects; a stand-by with an expected delay
//                    (HOLD n) re-bases its request on the version it made, before step 8 (Q12 b); a relation whose
//                    request closed without a grant ends (M2).

const { put } = require('./world.js');
const { target, runStep, versionOf, subjectOf } = require('./step.js');
const { follow } = require('./derive.js');
const { endUngranted } = require('./ungranted.js');
const { answerRequest, answerFor, rebase, isOpen, compareIds } = require('../requests.js');
const { refuse, isRefusal } = require('../refusal.js');

/** The request `input` (a controller's fact or relation entry) would answer: null, the request, or CHOOSE. */
function matchingRequest(world, input) {
  const same = (r) => (input.relation !== undefined
    ? Boolean(r.relation) && r.relation.kind === input.relation && r.relation.id === input.relationId
    : r.fact === input.fact);
  const found = Object.values(world.requests)
    .filter(r => isOpen(r) && r.to === input.hat && r.subjectId === input.subjectId && answerFor(r, input.kind) !== null && same(r))
    .sort((a, b) => compareIds(a.id, b.id));
  if (found.length > 1) return refuse('CHOOSE', { detail: 'answer one request', candidates: found.map(r => r.id) });
  return found[0] ?? null;
}

/**
 * Answer a request (the answer input's hat was checked by may()).
 * @returns {{ draft, request } | Refusal} UNKNOWN_SUBJECT (no such request, or its record is gone), SUBJECT_ENDED,
 *          answerRequest's refusals, the grant's own refusal, or an effect's
 */
function answerStep(draft, input, env) {
  const id = input.requestId;
  const req = typeof id === 'string' && Object.hasOwn(draft.world.requests, id) ? draft.world.requests[id] : null;
  if (!req) return refuse('UNKNOWN_SUBJECT', { detail: `request ${id}` });
  const subject = subjectOf(draft.world, req.subjectId);
  if (isRefusal(subject)) return subject;
  const answered = answerRequest(req, { hat: input.hat, answer: input.answer, args: input.args ?? {} });
  if (isRefusal(answered)) return answered;
  const ref = { type: 'request', id };
  const closed = put(draft, ref, answered.request);
  if (!answered.apply) {
    const ended = endUngranted(closed, answered.request, env, 0);
    return isRefusal(ended) ? ended : { draft: ended, request: req };
  }
  const tgt = target(closed.world, answered.apply, subject);
  if (isRefusal(tgt)) return tgt;
  const done = runStep(closed, answered.apply, tgt, env.ctx);
  if (isRefusal(done)) return done;
  let d = follow(closed, done, env, 0);
  if (isRefusal(d)) return d;
  if (answered.rebase) d = put(d, ref, rebase(d.world.requests[id], versionOf(d.world, req)));
  return { draft: d, request: req };
}

module.exports = { matchingRequest, answerStep };
