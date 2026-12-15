'use strict';

// The surface grammar (STATE-MODEL-PLAN-S1 Task 6; docs/wip/DES-STATE-MODEL.md §5.7).
//   TX [@<field>] <taxiway…> [HS <rwy>…]   taxi (local)      HS <rwy>        hold short
//   LUAW <rwy> [@<intersection>] line up and wait (3-9-4)     CTO <rwy>       cleared for takeoff (local)
//   CXT   cancel takeoff (local)    AB   airborne (local)      CONT <rwy>      continue (local)
//   (CXT, AB, LND and PRK take an optional field word too: `PRK @LTAN`)
//   L|TG|SG|LA|OPT <rwy> [R]   land: full stop (TBL 2-3-11 L), touch-and-go, stop-and-go, low approach, option (local);
//                              R = altitude-restricted low approach (3-10-10; the transition refuses it on any type but LA)
//   LND   landed (local)        PRK  parked (local)
// <rwy> may be left out: the flight's own end is meant (runway-token.js withOwnEnd).
// A runway token is a runway end (`05`) made `<field>/<end>` with the field of the flight's surface.runwayEnd, else the
// hat's one field (runway-token.js entryField; two -> CHOOSE, none -> BAD_ARGS for a bare token). A kind with no
// runway token gets that field as `field` (questions.md Q13), so the writer rules can find the movement area's or
// runway's owner; with no field it goes without, and the writer rules refuse (ruling M10). A typed field word
// `@<field>` after the token picks the field (runway-token.js fieldWord; STATE-MODEL-PLAN-S2 questions.md Q5).

const { refuse, isRefusal } = require('../refusal.js');
const { noMoreThan, missingWord, grammarOf } = require('./words.js');
const { entryField, fieldWord, runwayEnd, withOwnEnd, withFieldArg } = require('./runway-token.js');

const LANDING = { L: 'FULL_STOP', TG: 'TOUCH_AND_GO', SG: 'STOP_AND_GO', LA: 'LOW_APPROACH', OPT: 'OPTION' };

const endOf = (word, ctx) => runwayEnd(word, ctx, entryField);

/** A kind's words without its field word, and its field: the typed one, else the entry's (or a refusal). */
function fieldOfKind(all, ctx) {
  const fw = fieldWord(all, ctx);
  if (isRefusal(fw)) return fw;
  const field = fw.field ?? entryField(ctx);
  return isRefusal(field) ? field : { words: fw.words, field };
}

function taxi(all, ctx) {
  const kindField = fieldOfKind(all, ctx);
  if (isRefusal(kindField)) return kindField;
  const { words, field } = kindField;
  const hs = words.indexOf('HS');
  const route = words.slice(1, hs < 0 ? undefined : hs);
  if (route.length === 0) return refuse('BAD_ARGS', { detail: 'missing taxi route' });
  const holdShort = [];
  if (hs >= 0) {
    const ends = words.slice(hs + 1).filter(w => w !== 'HS');
    if (ends.length === 0) return refuse('BAD_ARGS', { detail: 'missing runway after HS' });
    for (const w of ends) {
      const end = runwayEnd(w, ctx, () => field);   // the taxi's own field: typed, else the entry's
      if (isRefusal(end)) return end;
      holdShort.push(end);
    }
  }
  return withFieldArg({ kind: 'taxi', args: { route: [...route], holdShort } }, field);
}

function luaw(typed, ctx) {
  const words = withOwnEnd(typed, ctx, /^@/);
  const end = endOf(words[1], ctx);
  if (isRefusal(end)) return end;
  const args = { runwayEnd: end };
  if (words[2] !== undefined) {
    if (!/^@.+$/.test(words[2])) return refuse('BAD_ARGS', { detail: `not an intersection: ${words[2]}` });
    args.intersection = words[2].slice(1);
  }
  return noMoreThan(words, 3) ?? { kind: 'luaw', args };
}

function land(typed, ctx) {
  const words = withOwnEnd(typed, ctx, /^R$/);
  const end = endOf(words[1], ctx);
  if (isRefusal(end)) return end;
  const args = { runwayEnd: end, landingType: LANDING[words[0]] };
  if (words[2] !== undefined) {
    if (words[2] !== 'R') return refuse('BAD_ARGS', { detail: `unexpected ${words[2]}` });
    args.restrictedLowApproach = true;
  }
  return noMoreThan(words, 3) ?? { kind: 'land', args };
}

/** A kind with one runway token and nothing after it. */
const withRunway = (kind) => (typed, ctx) => {
  const words = withOwnEnd(typed, ctx);
  const bad = missingWord(words, 1, 'runway') ?? noMoreThan(words, 2);
  if (bad) return bad;
  const end = endOf(words[1], ctx);
  return isRefusal(end) ? end : { kind, args: { runwayEnd: end } };
};

/** A one-word kind; it gets the typed field, else the entry's (questions.md Q13; S2 Q5). */
const withField = (kind) => (all, ctx) => {
  const fw = fieldWord(all, ctx);
  if (isRefusal(fw)) return fw;
  const bad = noMoreThan(fw.words, 1);
  if (bad) return bad;
  return withFieldArg({ kind, args: {} }, fw.field ?? entryField(ctx));
};

module.exports = grammarOf('surface', {
  '^TX$': taxi,
  '^HS$': withRunway('holdShort'),
  '^LUAW$': luaw,
  '^CTO$': withRunway('takeoff'),
  '^CXT$': withField('cancelTakeoff'),
  '^AB$': withField('airborne'),
  '^(L|TG|SG|LA|OPT)$': land,
  '^CONT$': withRunway('continue'),
  '^LND$': withField('landed'),
  '^PRK$': withField('park'),
});
