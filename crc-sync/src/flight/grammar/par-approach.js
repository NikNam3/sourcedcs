'use strict';

// The PAR approach values' typed words, on a runway-end place that has a PAR (facts/place/par-approach.js, ADR 0190;
// H153; short, local words): TDZE <ft>, TCH <ft>, DH <ft>, GPA <deg> set a value; X TDZE, X TCH, X DH, X GPA give the
// file's back. The limits and the rounding are the fact's (par-values.js); here only the number's form. WORDS and
// CLEAR_WORDS are the one list of the words: the PAR sensor sends them with each value (src/par/approach.js), so the
// client composes an entry without quoting this grammar.

const { grammarOf, noMoreThan, missingWord, extraWord } = require('./words.js');

/** The value -> its word. */
const WORDS = Object.freeze({ tdzeFt: 'TDZE', tchFt: 'TCH', dhFt: 'DH', gpaDeg: 'GPA' });
const CLEAR_WORDS = Object.freeze(Object.fromEntries(Object.entries(WORDS).map(([f, w]) => [f, `X ${w}`])));
/** The number forms: feet whole (a TDZE may be below sea level), the angle to hundredths. */
const FORMS = Object.freeze({ tdzeFt: /^-?\d{1,5}$/, tchFt: /^\d{1,3}$/, dhFt: /^\d{1,4}$/, gpaDeg: /^\d(\.\d{1,2})?$/ });

const setter = (field) => (words) => {
  const missing = missingWord(words, 1, `${WORDS[field]} value`);
  if (missing) return missing;
  if (!FORMS[field].test(words[1])) return extraWord(words[1]);
  return noMoreThan(words, 2) ?? { kind: 'set', args: { field, value: Number(words[1]) } };
};
const resetter = (field) => (words) => noMoreThan(words, 1) ?? { kind: 'reset', args: { field } };

const table = {};
for (const [field, word] of Object.entries(WORDS)) {
  table[`^${word}$`] = setter(field);
  table[`^X ${word}$`] = resetter(field);
}

module.exports = { ...grammarOf('parApproach', table), WORDS, CLEAR_WORDS };
