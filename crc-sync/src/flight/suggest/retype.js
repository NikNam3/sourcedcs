'use strict';

// A CHOOSE's candidates as whole entries (STATE-MODEL-PLAN-S3 Task 3; DES-STATE-MODEL §2: never a first match). A
// candidate is a word the controller can type (a runway with its field, `@LTAN`, a `when` word, a callsign), and where it
// goes depends on the entry: right after the head (`X VS` is one), at the end, in place of the word it makes whole, or in
// place of the head (`FC AP` for an `AP` that is a fix too). Each place is tried in that order and the first the dry run takes is the entry; a candidate no place takes is left out.

const { headed } = require('../grammar/words.js');

/**
 * @param {string} text the entry that was answered CHOOSE
 * @param {string[]} candidates the refusal's
 * @param {(text: string) => { refusal?: string }} tries the dry run
 * @returns {string[]} one whole entry per candidate that has one
 */
function retype(text, candidates, tries) {
  const words = headed(text.toUpperCase().trim().split(/\s+/));
  const [head, ...rest] = words;
  const out = [];
  for (const c of candidates ?? []) {
    const forms = [[head, c, ...rest], [...words, c], ...rest.map((_, i) => [head, ...rest.with(i, c)]), [c, ...rest]];
    const form = forms.map(f => f.join(' ')).find(t => !tries(t).refusal);
    if (form !== undefined && !out.includes(form)) out.push(form);
  }
  return out;
}

module.exports = { retype };
