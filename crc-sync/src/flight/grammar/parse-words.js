'use strict';

// Small word checks the fact grammars share (docs/wip/DES-STATE-MODEL.md §5.7; STATE-MODEL-PLAN-S1 Tasks 2-6). The
// router (Task 15) hands a grammar the upper-cased words of an entry, `words[0]` being the token it claimed.

const { refuse } = require('../refusal.js');

/** BAD_ARGS when there are words from index `n` on (the entry is complete before them), else null. */
function extraWord(words, n) {
  return words.length > n ? refuse('BAD_ARGS', { detail: `unexpected ${words[n]}` }) : null;
}

/** BAD_ARGS naming `what` when there is no word at index `n`, else null. */
function missingWord(words, n, what) {
  return words.length <= n ? refuse('BAD_ARGS', { detail: `missing ${what}` }) : null;
}

/** An altitude word, three digits in hundreds of feet (`120`), as a number; anything else null. */
function altWord(word) {
  return typeof word === 'string' && /^\d{3}$/.test(word) ? Number(word) : null;
}

/** The first `word` that matches one of `table`'s regex sources: its key, or null. */
function tokenKey(table, word) {
  for (const [key, src] of Object.entries(table)) if (new RegExp(src).test(word)) return key;
  return null;
}

module.exports = { extraWord, missingWord, altWord, tokenKey };
