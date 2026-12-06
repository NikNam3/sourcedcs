'use strict';

// The vertical grammar (STATE-MODEL-PLAN-S1 Task 2; docs/wip/DES-STATE-MODEL.md §5.7). Altitudes in hundreds of feet.
//   120             maintain            B120150  block           CRZ090   cruise
//   CVIA[230]       climbVia            DVIA[110] descendVia     OTP[085] otp (TBL 2-3-12 OTP)
//   VFRC100         vfrClimb (local)    PD050    pd (TBL 2-3-11 PD)
//   CR <FIX> <alt>[A|B]   restrict (local; A at or above, B at or below, neither at)
//   EXP350 [@<FIX>|@<hhmm>|<n>M]   expect (local; <n>M = n minutes after departure, 4-3-2 e 3)
// The fix is checked by the transition (UNKNOWN_FIX), except an @ word, which atWord resolves here.

const { refuse } = require('../refusal.js');
const { atWord } = require('./time.js');
const { extraWord, missingWord, altWord, tokenKey } = require('./parse-words.js');

const TOKENS = {
  maintain: '^\\d{3}$',
  block: '^B\\d{3}\\d{3}$',
  cruise: '^CRZ\\d{3}$',
  climbVia: '^CVIA(\\d{3})?$',
  descendVia: '^DVIA(\\d{3})?$',
  otp: '^OTP(\\d{3})?$',
  vfrClimb: '^VFRC\\d{3}$',
  pd: '^PD\\d{3}$',
  restrict: '^CR$',
  expect: '^EXP\\d{3}$',
};
const MODE = { A: 'AT_OR_ABOVE', B: 'AT_OR_BELOW', '': 'AT' };

/** The trailing three digits of a token, or undefined when it has none (CVIA, DVIA, OTP). */
function tail(word) {
  const m = /(\d{3})$/.exec(word);
  return m ? Number(m[1]) : undefined;
}

function restrict(words) {
  const missing = missingWord(words, 1, 'fix') || missingWord(words, 2, 'altitude');
  if (missing) return missing;
  const m = /^(\d{3})([AB]?)$/.exec(words[2]);
  if (!m) return refuse('BAD_ARGS', { detail: `not an altitude: ${words[2]}` });
  return extraWord(words, 3) || { kind: 'restrict', args: { fix: words[1], alt: Number(m[1]), mode: MODE[m[2]] } };
}

function expect(words, ctx) {
  const args = { alt: tail(words[0]) };
  const word = words[1];
  if (word !== undefined) {
    const min = /^(\d+)M$/.exec(word);
    if (min) {
      if (Number(min[1]) < 1) return refuse('BAD_ARGS', { detail: 'minutes after departure' });
      args.at = { afterDepartureMin: Number(min[1]) };
    } else {
      const at = atWord(word, ctx.lookups, ctx.now);
      if (at.refusal) return at;
      if (Object.hasOwn(at, 'atAltFt')) return refuse('BAD_ARGS', { detail: 'expect at a time or a fix' });
      args.at = at;
    }
  }
  return extraWord(words, 2) || { kind: 'expect', args };
}

function parse(words, ctx) {
  const key = tokenKey(TOKENS, words[0]);
  if (key === 'restrict') return restrict(words);
  if (key === 'expect') return expect(words, ctx);
  const extra = extraWord(words, 1);
  if (extra) return extra;
  if (key === 'maintain') return { kind: 'maintain', args: { alt: altWord(words[0]) } };
  if (key === 'block') return { kind: 'block', args: { lo: Number(words[0].slice(1, 4)), hi: Number(words[0].slice(4)) } };
  if (key === null) return refuse('UNKNOWN_TOKEN', { detail: words[0] });
  const alt = tail(words[0]);
  return { kind: key, args: alt === undefined ? {} : { alt } };
}

module.exports = { fact: 'vertical', tokens: Object.values(TOKENS), parse };
