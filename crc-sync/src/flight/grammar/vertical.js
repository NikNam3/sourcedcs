'use strict';

// The vertical grammar (STATE-MODEL-PLAN-S1 Task 2; docs/wip/DES-STATE-MODEL.md §5.7). Altitudes in hundreds of feet.
//   120               maintain            120B150    block
//   120[A|B] @<FIX>   restrict: cross the fix at, at or above (A), at or below (B) it (local)
//   CRZ 090           cruise              PD 050     pd (TBL 2-3-11 PD)
//   SID [230]         climbVia            STAR [110] descendVia (local: CVIA read like `C VIA`, a route)
//   OTP [085]         otp (TBL 2-3-12 OTP)           VFRC 100  vfrClimb (local)
//   E 350 [@<FIX>|@<hhmm>|<n>M]   expect (local; <n>M = n minutes after departure, 4-3-2 e 3). Before departure it needs a time or a
//                                 fix (4-3-2 e, 14 CFR 91.185): with none typed it is ten minutes after it, the order's example (H301)
//   X E                 nothing is expected any more (local)
//   X ALT               resumeVfr: the altitude of a VFR flight is its own again (7-7-5; local word)
//   BD                  beginDescent: "BEGIN DESCENT" on a PAR approach (5-12-3; local word)
//   60                  refused, naming the three digits it takes (`060`): STARS and ERAM take an altitude as three digits,
//                       and a shorter number is a runway's (`ILS 05`), so it is never read as an altitude
// An @ word is resolved here (time.js atWord).

const { refuse, isRefusal } = require('../refusal.js');
const { atWord } = require('./time.js');
const { subjectFact } = require('../read-subject.js');
const { GROUND } = require('../facts/surface-values.js');
const { noMoreThan, missingWord, altWord, grammarOf, single } = require('./words.js');

const EXPECT_MIN = 10;
const MODE = { A: 'AT_OR_ABOVE', B: 'AT_OR_BELOW', '': 'AT' };

/** The altitude word at `i`, else BAD_ARGS naming what is there. */
function altAt(words, i) {
  const missing = missingWord(words, i, 'altitude');
  if (missing) return missing;
  return altWord(words[i]) ?? refuse('BAD_ARGS', { detail: `not an altitude: ${words[i]}` });
}

/** A verb with its altitude behind it, `needed` or not. */
const withAlt = (kind, { needed }) => (words) => {
  if (!needed && words.length === 1) return { kind, args: {} };
  const alt = altAt(words, 1);
  return isRefusal(alt) ? alt : noMoreThan(words, 2) ?? { kind, args: { alt } };
};

function block(words) {
  const [lo, hi] = words[0].match(/\d{3}/g).map(Number);
  return noMoreThan(words, 1) ?? { kind: 'block', args: { lo, hi } };
}

/** An altitude alone, or at a fix. */
function altitude(words, ctx) {
  const [, digits, mode] = /^(\d{3})([AB]?)$/.exec(words[0]);
  const alt = Number(digits);
  if (words.length === 1) return mode ? refuse('BAD_ARGS', { detail: `${words[0]} at which fix: @<FIX>` }) : { kind: 'maintain', args: { alt } };
  const extra = noMoreThan(words, 2);
  if (extra) return extra;
  const at = atWord(words[1], ctx.lookups, ctx.now);
  if (isRefusal(at)) return at;
  return at.atFix ? { kind: 'restrict', args: { fix: at.atFix, alt, mode: MODE[mode] } } : refuse('BAD_ARGS', { detail: `${words[1]} is not a fix` });
}

/** One or two digits: not an altitude, but the refusal names the one it would be. */
function shortAlt(words) {
  const [, digits, mode] = /^(\d{1,2})([AB]?)$/.exec(words[0]);
  return refuse('BAD_ARGS', { detail: `altitude in three digits: ${digits.padStart(3, '0')}${mode}` });
}

function expect(words, ctx) {
  const alt = altAt(words, 1);
  if (isRefusal(alt)) return alt;
  const args = { alt };
  const word = words[2];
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
  } else if (GROUND.includes(subjectFact(ctx, 'surface')?.state)) {
    args.at = { afterDepartureMin: EXPECT_MIN };
  }
  return noMoreThan(words, 3) ?? { kind: 'expect', args };
}

module.exports = grammarOf('vertical', {
  '^\\d{3}[AB]?$': altitude,
  '^\\d{1,2}[AB]?$': shortAlt,
  '^\\d{3}B\\d{3}$': block,
  '^CRZ$': withAlt('cruise', { needed: true }),
  '^SID$': withAlt('climbVia', { needed: false }),
  '^STAR$': withAlt('descendVia', { needed: false }),
  '^OTP$': withAlt('otp', { needed: false }),
  '^VFRC$': withAlt('vfrClimb', { needed: true }),
  '^PD$': withAlt('pd', { needed: true }),
  '^E$': expect,
  '^X E$': single('expectOver'),
  '^X ALT$': single('resumeVfr'),
  '^BD$': single('beginDescent'),
});
