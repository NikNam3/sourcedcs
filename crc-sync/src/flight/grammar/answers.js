'use strict';

// The typed answers to a request (STATE-MODEL-PLAN-S1 Task 15; docs/wip/DES-STATE-MODEL.md §5.4; questions.md Q31):
//   UN   unable: refuses the oldest open request on the strip's flight addressed to the hat (2-1-18)
//   SB   stand by, the same request (local: 2-1-18's "stand by" is not an answer, the request stays)
// Grant stays the client's key (Space). No open request to the hat is REQUEST_CLOSED, never another hat's request.

const { refuse } = require('../refusal.js');
const { oldestFor } = require('../requests.js');
const { noMoreThan } = require('./words.js');

const ANSWER_OF = Object.freeze({ UN: 'unable', SB: 'standBy' });

/**
 * @param {string[]} words upper case; words[0] is UN or SB
 * @param {object} ctx Ctx with world, subjectId and hat
 * @returns {{ answer: string, requestId: string } | object} the answer input's core, or a refusal
 */
function parse(words, ctx) {
  const extra = noMoreThan(words, 1);
  if (extra) return extra;
  const req = oldestFor(ctx.world, ctx.subjectId, ctx.hat);
  if (!req) return refuse('REQUEST_CLOSED', { detail: `no open request to ${ctx.hat ?? 'nobody'}` });
  return { answer: ANSWER_OF[words[0]], requestId: req.id };
}

module.exports = Object.freeze({
  name: 'answer',
  tokens: Object.freeze(Object.keys(ANSWER_OF).map(w => `^${w}$`)),
  parse,
});
