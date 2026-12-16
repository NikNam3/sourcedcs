'use strict';

// Where the next action of a typed line ends (docs/wip/STRIP-LINE.md, H290). The grammar says it: the longest run of
// words it takes as one command is one action, so whatever is one command typed alone is one on a line too, and nothing
// is guessed. A CHOOSE is an answer, not a wrong length: it is asked about the action it stands in. So is AIRSPACE_COLD: the
// altitude behind ENT is its own, and is not assigned when no hot block holds it. A place takes the whole line as one command.

const { parseWords } = require('../grammar/index.js');
const { isExtraWord } = require('../grammar/words.js');
const { isRefusal } = require('../refusal.js');

/** Refusals that answer the words as one action, whatever a shorter run would mean. */
const ANSWERS = Object.freeze(['CHOOSE', 'AIRSPACE_COLD']);

/** What says most about why the words are no command: not that one is too many, when a shorter run has a reason too. */
const reasonOf = (refusals) => refusals.find(r => !isExtraWord(r)) ?? null;

/** Whether some command starts with `word`; nothing left is no slip either. */
const startsAction = (word, ctx) => word === undefined || parseWords([word], null, ctx).refusal !== 'UNKNOWN_TOKEN';

/**
 * @param {string[]} words what is left of the line, without its CW group; at least one
 * @param {string[]|null} attest the Positions of the CW group
 * @param {object} ctx the grammar's ctx: subjectId, hat, world, lookups, now
 * @returns {{ length: number, parsed: object, slip: object|null } | { refusal }} the first `length` words are the action;
 *   `slip` a refusal when the word behind them starts no action and the grammar says what is wrong with it as part of this
 *   one (`H KEMER EFC 2560`): then it is a slip in this action, not the next one
 */
function nextAction(words, attest, ctx) {
  const onePlace = Object.hasOwn(ctx.world.places, ctx.subjectId);
  const refusals = [];
  for (let length = words.length; length >= (onePlace ? words.length : 1); length--) {
    const parsed = parseWords(words.slice(0, length), attest, ctx);
    if (!isRefusal(parsed)) return { length, parsed, slip: startsAction(words[length], ctx) ? null : reasonOf(refusals) };
    if (ANSWERS.includes(parsed.refusal)) return parsed;
    refusals.push(parsed);
  }
  return reasonOf(refusals) ?? refusals[0];
}

module.exports = { nextAction };
