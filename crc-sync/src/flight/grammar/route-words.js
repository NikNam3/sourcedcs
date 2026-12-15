'use strict';

// A typed or filed route as route names (STATE-MODEL-PLAN-S3 Task 2; docs/wip/STATE-MODEL-S3-HANDOFF.md §7). `DCT`
// between two fixes says only that no airway joins them, and the departure and destination aerodromes stand before and
// after the route: neither is a name the lateral fact keeps (lateral-route.js: fixes and airways). Everything else stays
// as typed, so the transition refuses a name nobody knows.
//   routeWords(words, { departure, destination })   the names
//   typedRoute(words, ctx)                          the names of a typed route, or a refusal: BAD_ARGS for none, the
//                                                   first word that is no fix or airway (UNKNOWN_FIX), and a last word
//                                                   that is a turn or a speed too (`L090`): an airway joins two fixes,
//                                                   so it is the next action of the line (H290)
//   routeEnds(ctx)                                  the subject flight's two aerodromes: the filed plan's, the
//                                                   destination the clearance's when it was amended (4-2-5)

const { refuse } = require('../refusal.js');
const { routeRefusal } = require('../facts/lateral-route.js');
const { extraWord, isValueWord } = require('./words.js');
const { subjectFact } = require('../read-subject.js');

const DIRECT = 'DCT';

/**
 * @param {string[]} words upper case
 * @param {{ departure: string|null, destination: string|null }} ends
 * @returns {string[]} the route names, possibly none
 */
function routeWords(words, { departure, destination }) {
  const names = words.filter(w => w !== DIRECT);
  if (departure !== null && names[0] === departure) names.shift();
  if (destination !== null && names[names.length - 1] === destination) names.pop();
  return names;
}

/** @returns {{ departure: string|null, destination: string|null }} see the head of this file */
function routeEnds(ctx) {
  const plan = ctx.lookups.filedPlan(ctx.subjectId);
  const clearance = subjectFact(ctx, 'clearance');
  return { departure: plan?.departure ?? null, destination: clearance?.values?.destination ?? plan?.destination ?? null };
}

/** @returns {string[]|{ refusal }} see the head of this file */
function typedRoute(words, ctx) {
  const names = routeWords(words, routeEnds(ctx));
  if (names.length === 0) return refuse('BAD_ARGS', { detail: 'missing route' });
  const last = words[words.length - 1];
  return routeRefusal(names, ctx.lookups) ?? (isValueWord(last) ? extraWord(last) : names);
}

module.exports = { routeWords, routeEnds, typedRoute };
