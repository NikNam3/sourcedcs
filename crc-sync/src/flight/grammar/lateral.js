'use strict';

// The lateral grammar (STATE-MODEL-PLAN-S1 Task 3; docs/wip/DES-STATE-MODEL.md §5.7).
//   [DCT] <FIX>                    direct; the fix alone says it, DCT where its name means something else too
//   VIA [SID <name>] <route…>      route (local); DCT and the route's own aerodromes are left out (route-words.js)
//   L090 | R090 | H090 [<alt>]     heading with the turn (TBL 2-3-12 TL/TR), or fly heading (local)
//   RH [<alt>]                     runway heading (TBL 2-3-12 RH); <alt> is Q8's altitude for a vector off a SID
//   RON                            resume own navigation (local)
//   H <FIX> [N|NE|…] [<n>NM|<n>M] [L] (EFC <hhmm>|NDE)   hold (TBL 2-3-11 H; NDE "no delay expected", local, Q9);
//                                  turns are right unless L (standard pattern); the transition refuses neither EFC nor NDE
//   ILS|LOC|PA|SA|VA|CT|TAC|RNAV|GPS|NDB|VR|BC|FMS [<rwy>] [SI|CIR|SS] [<alt>]   approach (TBL 2-3-12; TAC is its TA, local:
//                                  `TA 05` reads like `T A 05`, H287); SI straight-in,
//                                  CIR circling, SS side-step, <alt> maintain until established (4-8-1 b 2); without the
//                                  runway the one it is bound to, else it is asked for (runway-token.js withOwnEnd)
//   HI|LO <approach> …             the same, which procedure of a chart that has a high and a low one (4-8-1 a 1 b)
//   X ILS …                        cancel approach clearance (local), by the approach it is cleared for
//   MA                             missed approach (TBL 2-3-12)      CO <text…>   climb-out instructions (local)
// The runway of an approach is the hat's field (runway-token.js hatField): the field the flight sits on says nothing
// about where it lands. A fix is checked by the transition; EFC is `hhmm` mission time (time.js).

const { refuse, isRefusal } = require('../refusal.js');
const { hhmmToMs } = require('./time.js');
const { noMoreThan, missingWord, altWord, grammarOf, single, cancelled } = require('./words.js');
const { subjectFact } = require('../read-subject.js');
const { typedRoute } = require('./route-words.js');
const { hatField, runwayEnd, withOwnEnd } = require('./runway-token.js');
const { DIRECTIONS, APPROACH_TYPES, CHART_APPROACHES, STARTS } = require('../facts/lateral-args.js');

/** An optional altitude word at `i`, then nothing: `{ alt }`, `{}` or BAD_ARGS. */
function optionalAlt(words, i) {
  if (words[i] === undefined) return {};
  const alt = altWord(words[i]);
  if (alt === null) return refuse('BAD_ARGS', { detail: `not an altitude: ${words[i]}` });
  return noMoreThan(words, i + 1) ?? { alt };
}

function heading(words) {
  const rest = optionalAlt(words, 1);
  const [side] = words[0];
  return isRefusal(rest) ? rest : { kind: 'heading', args: { heading: Number(words[0].slice(1)), turn: side === 'H' ? null : side, ...rest } };
}

function route(words, ctx) {
  const hasSid = words[1] === 'SID' && words.length >= 4;
  const names = typedRoute(words.slice(hasSid ? 3 : 1), ctx);
  if (isRefusal(names)) return names;
  return { kind: 'route', args: hasSid ? { route: names, sid: words[2] } : { route: names } };
}

/** The words after `H <FIX>`, each kind at most once. */
const HOLD_WORDS = [
  ['dir', (w) => (DIRECTIONS.includes(w) ? w : undefined)],
  ['legNm', (w) => { const m = /^(\d+(?:\.\d+)?)NM$/.exec(w); return m ? Number(m[1]) : undefined; }],
  ['legMin', (w) => { const m = /^(\d+(?:\.\d+)?)M$/.exec(w); return m ? Number(m[1]) : undefined; }],
  ['turns', (w) => (w === 'L' ? 'L' : undefined)],
  ['noDelay', (w) => (w === 'NDE' ? true : undefined)],
];

function hold(words, ctx) {
  const missing = missingWord(words, 1, 'fix');
  if (missing) return missing;
  const args = { fix: words[1] };
  const rest = words.slice(2);
  const efc = rest.indexOf('EFC');
  if (efc >= 0) {
    const [, time] = rest.splice(efc, 2);
    args.efc = hhmmToMs(time, ctx.now);
    if (args.efc === null) return refuse('BAD_ARGS', { detail: `EFC needs a time, not ${time ?? 'nothing'}` });
  }
  for (const w of rest) {
    const hit = HOLD_WORDS.map(([key, read]) => [key, read(w)]).find(([, v]) => v !== undefined);
    if (!hit || Object.hasOwn(args, hit[0])) return refuse('BAD_ARGS', { detail: `unexpected ${w}` });
    args[hit[0]] = hit[1];
  }
  return { kind: 'hold', args: { turns: 'R', ...args } };
}

const APPROACH_FLAGS = { SI: 'straightIn', CIR: 'circling', SS: 'sidestep' };

/** What may stand behind an approach whose runway was left out. */
const AFTER_RUNWAY = /^(SI|CIR|SS|\d{3})$/;

function approach(typed, ctx) {
  const words = withOwnEnd(typed, ctx, AFTER_RUNWAY);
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

/** HI TAC 23: `HI` before an approach flown from a chart. */
function namedApproach(words, ctx) {
  const missing = missingWord(words, 1, 'approach');
  if (missing) return missing;
  if (!CHART_APPROACHES.includes(words[1])) return refuse('BAD_ARGS', { detail: `unexpected ${words[1]}` });
  const said = approach(words.slice(1), ctx);
  return isRefusal(said) ? said : { ...said, args: { ...said.args, start: words[0] } };
}

/** X ILS: the approach it is cleared for, by its name. */
function cancelApproach(words, ctx) {
  const said = cancelled(words[0]);
  const type = subjectFact(ctx, 'lateral')?.values?.approach?.type;
  return type && type !== said ? refuse('BAD_ARGS', { detail: `the approach is ${type}` }) : single('cancelApproach')(words);
}

function runwayHeading(words) {
  const rest = optionalAlt(words, 1);
  return isRefusal(rest) ? rest : { kind: 'runwayHeading', args: rest };
}

module.exports = grammarOf('lateral', {
  '^DCT$': (words) => missingWord(words, 1, 'fix') ?? noMoreThan(words, 2) ?? { kind: 'direct', args: { fix: words[1] } },
  '^VIA$': route,
  '^[LRH]\\d{3}$': heading,
  '^RH$': runwayHeading,
  '^RON$': single('resume'),
  '^H$': hold,
  [`^(${APPROACH_TYPES.join('|')})$`]: approach,
  [`^(${STARTS.join('|')})$`]: namedApproach,
  [`^X (${APPROACH_TYPES.join('|')})$`]: cancelApproach,
  '^MA$': single('missed'),
  '^CO$': (words) => missingWord(words, 1, 'climb-out instructions') ?? { kind: 'climbOut', args: { text: words.slice(1).join(' ') } },
}, { verb: 'DCT', knows: (word, ctx) => ctx.lookups.isFix(word) });
