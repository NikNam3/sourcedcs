'use strict';

// Small helpers the grammar modules share (STATE-MODEL-PLAN-S1 Tasks 4-7): a parse answers `{ kind, args }` or a
// refusal; a word the grammar does not expect is BAD_ARGS naming it, never ignored.

const { refuse } = require('../refusal.js');

const CANCEL = 'X';

/**
 * The words with `X` and the word it cancels as one head: `X TO` is a head of its own, as `TO` is, so a module names
 * what it cancels beside what it says.
 */
function headed(words) {
  return words[0] === CANCEL && words.length > 1 ? [`${CANCEL} ${words[1]}`, ...words.slice(2)] : words;
}

/** The word a cancelling head names: `X ILS` is `ILS`. */
const cancelled = (head) => head.slice(CANCEL.length + 1);

/** BAD_ARGS for the first word past `n`, or null when there is none. */
function noMoreThan(words, n) {
  return words.length > n ? refuse('BAD_ARGS', { detail: `unexpected ${words[n]}` }) : null;
}

/** BAD_ARGS naming `what` when there is no word at index `n`, or null. */
function missingWord(words, n, what) {
  return words.length <= n ? refuse('BAD_ARGS', { detail: `missing ${what}` }) : null;
}

/** An altitude word, three digits in hundreds of feet (`120`), as a number; anything else null. */
function altWord(word) {
  return typeof word === 'string' && /^\d{3}$/.test(word) ? Number(word) : null;
}

/**
 * A grammar module from `{ fact, tokens: { regexSource: parse } }`: parse dispatches on the head.
 * @param {{ verb: string, knows: (word, ctx) => boolean, listed?: (ctx) => string[] }} [names] the names this fact takes
 *   alone, and the verb they stand for (`KEMER` is `DCT KEMER`); `listed` every such name, when they can be listed
 */
function grammarOf(fact, table, names) {
  const entries = Object.entries(table).map(([src, fn]) => [new RegExp(src), fn]);
  return Object.freeze({
    fact,
    tokens: Object.freeze(Object.keys(table)),
    ...(names ? { names: Object.freeze(names) } : {}),
    parse(words, ctx) {
      const up = words.map(w => String(w).toUpperCase());
      const hit = entries.find(([re]) => re.test(up[0]));
      if (!hit) return refuse('UNKNOWN_TOKEN', { detail: up[0] });
      return hit[1](up, ctx);
    },
  });
}

/** A parse for a one-word token: `{ kind, args }`, nothing after the word. */
const single = (kind, args = {}) => (words) => noMoreThan(words, 1) ?? { kind, args: { ...args } };

module.exports = { CANCEL, headed, cancelled, noMoreThan, missingWord, altWord, grammarOf, single };
