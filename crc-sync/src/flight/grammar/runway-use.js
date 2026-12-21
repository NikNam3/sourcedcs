'use strict';

// The runway in use's typed words, on a runway-end place (facts/place/runway-use.js, ADR 0187; 7110.65 3-5-1,
// 2-9-3 e, f; short, local words): USE (arrivals and departures), ARR (arrivals only), DEP (departures only), each of
// the first two optionally with the approach in use (`ARR ILS`), and X USE (out of use). Only the runway owner may.

const { grammarOf, single, noMoreThan, extraWord } = require('./words.js');
const { APPROACH_TYPES } = require('../facts/lateral-args.js');

/** USE / ARR [approach]: the approach word, when there is one, is one of the approach types. */
const withApproach = (use) => (words) => {
  if (words.length === 1) return { kind: 'set', args: { use } };
  if (!APPROACH_TYPES.includes(words[1])) return extraWord(words[1]);
  return noMoreThan(words, 2) ?? { kind: 'set', args: { use, approach: words[1] } };
};

module.exports = grammarOf('runwayUse', {
  '^USE$': withApproach('BOTH'),
  '^ARR$': withApproach('ARRIVALS'),
  '^DEP$': single('set', { use: 'DEPARTURES' }),
  '^X USE$': single('set', { use: 'NONE' }),
});
