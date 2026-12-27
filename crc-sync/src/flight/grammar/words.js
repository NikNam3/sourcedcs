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

const EXTRA = 'unexpected ';

/** The refusal of a word a command has no place for. On a line the next action may start there (line/split.js). */
const extraWord = (word) => refuse('BAD_ARGS', { detail: `${EXTRA}${word}` });

/** Whether `refusal` is extraWord()'s. */
const isExtraWord = (refusal) => refusal.refusal === 'BAD_ARGS' && typeof refusal.detail === 'string' && refusal.detail.startsWith(EXTRA);

/** The refusal of the first word past `n`, or null when there is none. */
const noMoreThan = (words, n) => (words.length > n ? extraWord(words[n]) : null);

const VALUE = /^(\d{3}[AB]?|\d{3}B\d{3}|[LRH]\d{3}|S\d{3}[+-]?)$/;

/** An altitude, a block, a heading or a speed: an instruction of its own, never a taxiway or the end of a route (H290). */
const isValueWord = (word) => VALUE.test(word);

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

/** A parse for a word and one whole number after it: `{ kind, args: { [key]: number } }`; its range is the fact's. */
const withNumber = (kind, key) => (words) => {
  const missing = missingWord(words, 1, key);
  if (missing) return missing;
  return /^\d{1,4}$/.test(words[1]) ? noMoreThan(words, 2) ?? { kind, args: { [key]: Number(words[1]) } } : extraWord(words[1]);
};

module.exports = { CANCEL, headed, cancelled, extraWord, isExtraWord, isValueWord, noMoreThan, missingWord, altWord, grammarOf, single, withNumber };
