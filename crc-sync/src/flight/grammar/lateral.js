'use strict';

// The lateral grammar (STATE-MODEL-PLAN-S1 Task 3; docs/wip/DES-STATE-MODEL.md §5.7).
//   DCT <FIX>                      direct
//   RTE [SID <name>] <route…>      route (local)
//   TL090 | TR090 [<alt>]          heading with the turn (TBL 2-3-12 TL/TR); FH090 [<alt>] fly heading (local)
//   RH [<alt>]                     runway heading (TBL 2-3-12 RH); <alt> is Q8's altitude for a vector off a SID
//   RON                            resume own navigation (local)
//   H <FIX> [N|NE|…] [<n>NM|<n>M] [L] (EFC<hhmm>|NDE)   hold (TBL 2-3-11 H; NDE "no delay expected", local, Q9);
//                                  turns are right unless L (standard pattern); the transition refuses neither EFC nor NDE
//   IN <AREA>                      in area (local): the id of an airspace place in the world (questions.md Q24)
//   ILS|PA|SA|VA|CT|TA|RNAV|GPS|NDB|VR|BC|FMS <rwy> [SI|C|SS] [<alt>]   approach (TBL 2-3-12); SI straight-in,
//                                  C circling, SS side-step, <alt> maintain until established (4-8-1 b 2)
//   CXA                            cancel approach clearance (local)      MA   missed approach (TBL 2-3-12)
//   CO <text…>                     climb-out instructions (local)
// The runway of an approach is the hat's field (runway-token.js hatField): the field the flight sits on says nothing
// about where it lands. A fix is checked by the transition; EFC is `hhmm` mission time (time.js).

const { refuse } = require('../refusal.js');
const { hhmmToMs } = require('./time.js');
const { extraWord, missingWord, altWord, tokenKey } = require('./parse-words.js');
const { hatField, runwayEnd } = require('./runway-token.js');
const { DIRECTIONS, APPROACH_TYPES } = require('../facts/lateral-args.js');

const TOKENS = {
  direct: '^DCT$',
  route: '^RTE$',
  turn: '^(TL|TR)\\d{3}$',
  heading: '^FH\\d{3}$',
  runwayHeading: '^RH$',
  resume: '^RON$',
  hold: '^H$',
  inArea: '^IN$',
  approach: `^(${APPROACH_TYPES.join('|')})$`,
  cancelApproach: '^CXA$',
  missed: '^MA$',
  climbOut: '^CO$',
};

/** An optional altitude word at `i`, then nothing: `{ alt }`, `{}` or BAD_ARGS. */
function optionalAlt(words, i) {
  if (words[i] === undefined) return {};
  const alt = altWord(words[i]);
  if (alt === null) return refuse('BAD_ARGS', { detail: `not an altitude: ${words[i]}` });
  return extraWord(words, i + 1) || { alt };
}

function headingOf(words, turn) {
  const rest = optionalAlt(words, 1);
  return rest.refusal ? rest : { kind: 'heading', args: { heading: Number(words[0].slice(2)), turn, ...rest } };
}

function route(words) {
  const hasSid = words[1] === 'SID' && words.length >= 4;
  const names = words.slice(hasSid ? 3 : 1);
  if (names.length === 0) return refuse('BAD_ARGS', { detail: 'missing route' });
  return { kind: 'route', args: hasSid ? { route: [...names], sid: words[2] } : { route: [...names] } };
}

/** The words after `H <FIX>`, each kind at most once. */
const HOLD_WORDS = [
  ['dir', (w) => (DIRECTIONS.includes(w) ? w : undefined)],
  ['legNm', (w) => { const m = /^(\d+(?:\.\d+)?)NM$/.exec(w); return m ? Number(m[1]) : undefined; }],
  ['legMin', (w) => { const m = /^(\d+(?:\.\d+)?)M$/.exec(w); return m ? Number(m[1]) : undefined; }],
  ['turns', (w) => (w === 'L' ? 'L' : undefined)],
  ['efc', (w, ctx) => (/^EFC\d{4}$/.test(w) ? hhmmToMs(w.slice(3), ctx.now) : undefined)],
  ['noDelay', (w) => (w === 'NDE' ? true : undefined)],
];

function hold(words, ctx) {
  const missing = missingWord(words, 1, 'fix');
  if (missing) return missing;
  const args = { fix: words[1] };
  for (const w of words.slice(2)) {
    const hit = HOLD_WORDS.map(([key, read]) => [key, read(w, ctx)]).find(([, v]) => v !== undefined);
    if (!hit || Object.hasOwn(args, hit[0])) return refuse('BAD_ARGS', { detail: `unexpected ${w}` });
    if (hit[1] === null) return refuse('BAD_ARGS', { detail: `not a time: ${w}` });
    args[hit[0]] = hit[1];
  }
  return { kind: 'hold', args: { turns: 'R', ...args } };
}

function inArea(words, ctx) {
  const missing = missingWord(words, 1, 'area');
  if (missing) return missing;
  const place = Object.hasOwn(ctx.world.places, words[1]) ? ctx.world.places[words[1]] : null;
  if (!place || place.placeKind !== 'airspace') return refuse('UNKNOWN_SUBJECT', { detail: words[1] });
  return extraWord(words, 2) || { kind: 'inArea', args: { area: place.id } };
}

const APPROACH_FLAGS = { SI: 'straightIn', C: 'circling', SS: 'sidestep' };

function approach(words, ctx) {
  const end = runwayEnd(words[1], ctx, hatField);
  if (typeof end !== 'string') return end;
  const args = { type: words[0], runwayEnd: end };
  for (const w of words.slice(2)) {
    const key = APPROACH_FLAGS[w] ?? (altWord(w) !== null ? 'maintainUntilEstablished' : null);
    if (key === null || Object.hasOwn(args, key)) return refuse('BAD_ARGS', { detail: `unexpected ${w}` });
    args[key] = key === 'maintainUntilEstablished' ? altWord(w) : true;
  }
  return { kind: 'approach', args };
}

function parse(words, ctx) {
  const key = tokenKey(TOKENS, words[0]);
  switch (key) {
    case 'direct': return missingWord(words, 1, 'fix') || extraWord(words, 2) || { kind: 'direct', args: { fix: words[1] } };
    case 'route': return route(words);
    case 'turn': return headingOf(words, words[0][1]);
    case 'heading': return headingOf(words, null);
    case 'runwayHeading': { const rest = optionalAlt(words, 1); return rest.refusal ? rest : { kind: 'runwayHeading', args: rest }; }
    case 'hold': return hold(words, ctx);
    case 'inArea': return inArea(words, ctx);
    case 'approach': return approach(words, ctx);
    case 'climbOut': return missingWord(words, 1, 'climb-out instructions') || { kind: 'climbOut', args: { text: words.slice(1).join(' ') } };
    case 'resume': case 'cancelApproach': case 'missed': return extraWord(words, 1) || { kind: key, args: {} };
    default: return refuse('UNKNOWN_TOKEN', { detail: words[0] });
  }
}

module.exports = { fact: 'lateral', tokens: Object.values(TOKENS), parse };
