'use strict';

// The surface grammar (STATE-MODEL-PLAN-S1 Task 6; docs/wip/DES-STATE-MODEL.md §5.7).
//   TX <taxiway…> [HS <rwy>…]   taxi (local)                 HS <rwy>        hold short
//   LUAW <rwy> [@<intersection>] line up and wait (3-9-4)     CTO <rwy>       cleared for takeoff (local)
//   CXT   cancel takeoff (local)    AB   airborne (local)      CONT <rwy>      continue (local)
//   L|TG|SG|LA|OPT <rwy> [R]   land: full stop (TBL 2-3-11 L), touch-and-go, stop-and-go, low approach, option (local);
//                              R = altitude-restricted low approach (3-10-10; the transition refuses it on any type but LA)
//   LND   landed (local)        PRK  parked (local)
// A runway token is a runway end (`05`) made `<field>/<end>` with the field of the flight's surface.runwayEnd, else the
// hat's one field (runway-token.js entryField; two -> CHOOSE, none -> NOT_WRITER). A kind with no runway token gets
// that field as `field` (questions.md Q13), so the writer rules can find the movement area's or runway's owner.

const { refuse, isRefusal } = require('../refusal.js');
const { extraWord, missingWord, tokenKey } = require('./parse-words.js');
const { entryField, runwayEnd } = require('./runway-token.js');

const LANDING = { L: 'FULL_STOP', TG: 'TOUCH_AND_GO', SG: 'STOP_AND_GO', LA: 'LOW_APPROACH', OPT: 'OPTION' };
const TOKENS = {
  taxi: '^TX$',
  holdShort: '^HS$',
  luaw: '^LUAW$',
  takeoff: '^CTO$',
  cancelTakeoff: '^CXT$',
  airborne: '^AB$',
  land: '^(L|TG|SG|LA|OPT)$',
  continue: '^CONT$',
  landed: '^LND$',
  park: '^PRK$',
};
const RUNWAY_KINDS = ['holdShort', 'takeoff', 'continue'];

const endOf = (word, ctx) => runwayEnd(word, ctx, entryField);

function taxi(words, ctx) {
  const field = entryField(ctx);
  if (isRefusal(field)) return field;
  const hs = words.indexOf('HS');
  const route = words.slice(1, hs < 0 ? undefined : hs);
  if (route.length === 0) return refuse('BAD_ARGS', { detail: 'missing taxi route' });
  const holdShort = [];
  if (hs >= 0) {
    const ends = words.slice(hs + 1).filter(w => w !== 'HS');
    if (ends.length === 0) return refuse('BAD_ARGS', { detail: 'missing runway after HS' });
    for (const w of ends) {
      const end = endOf(w, ctx);
      if (isRefusal(end)) return end;
      holdShort.push(end);
    }
  }
  return { kind: 'taxi', args: { route: [...route], holdShort, field } };
}

function luaw(words, ctx) {
  const end = endOf(words[1], ctx);
  if (isRefusal(end)) return end;
  const args = { runwayEnd: end };
  if (words[2] !== undefined) {
    if (!/^@.+$/.test(words[2])) return refuse('BAD_ARGS', { detail: `not an intersection: ${words[2]}` });
    args.intersection = words[2].slice(1);
  }
  return extraWord(words, 3) || { kind: 'luaw', args };
}

function land(words, ctx) {
  const end = endOf(words[1], ctx);
  if (isRefusal(end)) return end;
  const args = { runwayEnd: end, landingType: LANDING[words[0]] };
  if (words[2] !== undefined) {
    if (words[2] !== 'R') return refuse('BAD_ARGS', { detail: `unexpected ${words[2]}` });
    args.restrictedLowApproach = true;
  }
  return extraWord(words, 3) || { kind: 'land', args };
}

function parse(words, ctx) {
  const key = tokenKey(TOKENS, words[0]);
  if (key === null) return refuse('UNKNOWN_TOKEN', { detail: words[0] });
  if (key === 'taxi') return taxi(words, ctx);
  if (key === 'luaw') return luaw(words, ctx);
  if (key === 'land') return land(words, ctx);
  if (RUNWAY_KINDS.includes(key)) {
    const missing = missingWord(words, 1, 'runway') || extraWord(words, 2);
    if (missing) return missing;
    const end = endOf(words[1], ctx);
    return isRefusal(end) ? end : { kind: key, args: { runwayEnd: end } };
  }
  const extra = extraWord(words, 1);
  if (extra) return extra;
  const field = entryField(ctx);
  return isRefusal(field) ? field : { kind: key, args: { field } };
}

module.exports = { fact: 'surface', tokens: Object.values(TOKENS), parse };
