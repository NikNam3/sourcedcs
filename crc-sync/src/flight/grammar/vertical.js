'use strict';

// The vertical grammar (STATE-MODEL-PLAN-S1 Task 2; docs/wip/DES-STATE-MODEL.md §5.7). Altitudes in hundreds of feet.
//   120             maintain            B120150  block           CRZ090   cruise
//                                       120B150  the same, as a strip shows it
//   CVIA[230]       climbVia            DVIA[110] descendVia     OTP[085] otp (TBL 2-3-12 OTP)
//   VFRC100         vfrClimb (local)    PD050    pd (TBL 2-3-11 PD)
//   CR <FIX> <alt>[A|B]   restrict (local; A at or above, B at or below, neither at)
//   EXP350 [@<FIX>|@<hhmm>|<n>M]   expect (local; <n>M = n minutes after departure, 4-3-2 e 3)
// The fix is checked by the transition (UNKNOWN_FIX), except an @ word, which atWord resolves here.

const { refuse, isRefusal } = require('../refusal.js');
const { atWord } = require('./time.js');
const { noMoreThan, missingWord, altWord, grammarOf } = require('./words.js');

const MODE = { A: 'AT_OR_ABOVE', B: 'AT_OR_BELOW', '': 'AT' };

/** A one-word token whose trailing three digits, when it has them, are the altitude. */
const withTail = (kind) => (words) => {
  const m = /(\d{3})$/.exec(words[0]);
  return noMoreThan(words, 1) ?? { kind, args: m ? { alt: Number(m[1]) } : {} };
};

/** Either way of typing a block: its two altitudes are the word's two groups of three digits. */
function block(words) {
  const [lo, hi] = words[0].match(/\d{3}/g).map(Number);
  return noMoreThan(words, 1) ?? { kind: 'block', args: { lo, hi } };
}

function restrict(words) {
  const missing = missingWord(words, 1, 'fix') ?? missingWord(words, 2, 'altitude');
  if (missing) return missing;
  const m = /^(\d{3})([AB]?)$/.exec(words[2]);
  if (!m) return refuse('BAD_ARGS', { detail: `not an altitude: ${words[2]}` });
  return noMoreThan(words, 3) ?? { kind: 'restrict', args: { fix: words[1], alt: Number(m[1]), mode: MODE[m[2]] } };
}

function expect(words, ctx) {
  const args = { alt: Number(words[0].slice(3)) };
  const word = words[1];
  if (word !== undefined) {
    const min = /^(\d+)M$/.exec(word);
    if (min) {
      if (Number(min[1]) < 1) return refuse('BAD_ARGS', { detail: 'minutes after departure' });
      args.at = { afterDepartureMin: Number(min[1]) };
    } else {
      const at = atWord(word, ctx.lookups, ctx.now);
      if (isRefusal(at)) return at;
      if (Object.hasOwn(at, 'atAltFt')) return refuse('BAD_ARGS', { detail: 'expect at a time or a fix' });
      args.at = at;
    }
  }
  return noMoreThan(words, 2) ?? { kind: 'expect', args };
}

module.exports = grammarOf('vertical', {
  '^\\d{3}$': (words) => noMoreThan(words, 1) ?? { kind: 'maintain', args: { alt: altWord(words[0]) } },
  '^B\\d{3}\\d{3}$': block,
  '^\\d{3}B\\d{3}$': block,
  '^CRZ\\d{3}$': withTail('cruise'),
  '^CVIA(\\d{3})?$': withTail('climbVia'),
  '^DVIA(\\d{3})?$': withTail('descendVia'),
  '^OTP(\\d{3})?$': withTail('otp'),
  '^VFRC\\d{3}$': withTail('vfrClimb'),
  '^PD\\d{3}$': withTail('pd'),
  '^CR$': restrict,
  '^EXP\\d{3}$': expect,
});
