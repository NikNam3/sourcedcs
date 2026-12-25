'use strict';

// Which transfer route an offer or a frequency change takes (docs/wip/DES-STATE-MODEL.md §6.4; H205, H212, H213;
// STATE-MODEL-PLAN-S1 Task 7; questions.md Q18, supervisor ruling M7). Used by control's `offer` and by the effects
// (Task 13 rows 13-15).
//   candidates   the routes from `from` to the Position or outside agency `to`
//   args.when    given: only those with that `when`
//   implied      else, when the flight's facts imply a `when` (WHEN below) and a candidate has it: those
//   plain        else the candidates without a `when`; when there is none but some carry a `when`, CHOOSE among
//                those (M7): a conditional route is never taken without its condition, and never falls to
//                frequency-only
// 0 → NO_ROUTE (a frequency change is then frequency only, H212); 1 → the route; more → CHOOSE (never a first match,
// DES §2). CHOOSE's candidates are words the controller can type after FC / HO: a route's `when` word, else the
// receiver's own word. Two routes no typed word tells apart cannot be chosen; the facility file must not hold them
// (stage 2 start-up check, mid review B9). `when` values are code (DES §6.4): a new one is added here.

const { refuse } = require('./refusal.js');
const { PROJECT_NM } = require('./receivers.js');
const { destinationFieldOf } = require('./world-reads.js');

/** when -> its typed word and whether the flight's facts imply it. */
const WHEN = Object.freeze({
  // A go-around (pattern) or a missed approach (lateral; an IFR arrival has no pattern, Q15) goes back to approach.
  GO_AROUND: { word: 'GA', implied: (f) => f?.facts?.pattern?.state === 'GO_AROUND' || f?.facts?.lateral?.state === 'MISSED_APPROACH' },
  SFA: { word: 'SFA', implied: () => false },
});
const WHENS = Object.freeze(Object.keys(WHEN));
/** typed word -> when (grammar/handoff-words.js). */
const WHEN_WORDS = Object.freeze(Object.fromEntries(WHENS.map(w => [WHEN[w].word, w])));

const hasWhen = (r) => r.when !== undefined && r.when !== null;
/** What the controller types to pick `r`. */
const wordOf = (r) => (hasWhen(r) ? WHEN[r.when]?.word ?? r.when : r.to ?? r.outside);
const choose = (sel) => refuse('CHOOSE', { candidates: [...new Set(sel.map(wordOf))] });

/**
 * The routes from `from` to the Position or outside agency `to`; a flight adds the routes between Facilities (S2), whose
 * flow its destination field in `world` decides (world-reads.js destinationFieldOf; mid review R2 M6).
 */
function routesTo(lookups, from, to, flight, world) {
  const destination = flight && world ? destinationFieldOf(world, flight.id, lookups) : null;
  return lookups.routes(from, flight?.id, destination).filter(r => r.to === to || r.outside === to);
}

/**
 * @param {{ from: string, to: string, when?: string, flight?: object|null, world?: object }} q `world` holds `flight`
 * @param {{ lookups: object }} ctx
 * @returns {{ route: object } | { refusal: 'NO_ROUTE'|'CHOOSE'|'BAD_ARGS' }}
 */
function pickRoute({ from, to, when, flight = null, world = null }, ctx) {
  if (when !== undefined && !WHENS.includes(when)) return refuse('BAD_ARGS', { detail: `unknown when ${when}` });
  const all = routesTo(ctx.lookups, from, to, flight, world);
  let sel;
  if (when !== undefined) sel = all.filter(r => r.when === when);
  else {
    const implied = WHENS.find(w => WHEN[w].implied(flight) && all.some(r => r.when === w));
    if (implied) sel = all.filter(r => r.when === implied);
    else {
      sel = all.filter(r => !hasWhen(r));
      if (sel.length === 0 && all.length > 0) return choose(all);
    }
  }
  if (sel.length === 0) return refuse('NO_ROUTE', { detail: `no route from ${from} to ${to}${when ? ` when ${when}` : ''}` });
  if (sel.length > 1) return choose(sel);
  return { route: sel[0] };
}

/** Why the airspace gives no route from `from` to `to`: `to` comes next but is too far ahead still, or another does. Null when it says nothing. */
function noRouteYet(from, to, flightId, lookups) {
  const next = lookups.noRouteWhy(from, flightId, to);
  if (next === null) return null;
  return next.to.includes(to) ? refuse('TOO_FAR_AHEAD', { detail: `${to} is ${next.nm} NM ahead, offered from ${PROJECT_NM} NM` })
    : refuse('OTHER_AIRSPACE_NEXT', { detail: `${next.to.join(' or ')}, ${next.nm} NM ahead` });
}

/** `to` names a Position, or an outside agency a route from `from` names (questions.md Q18). */
function knownReceiver(lookups, from, to) {
  if (lookups.isPosition(to)) return { position: to };
  if (from && lookups.routes(from).some(r => r.outside === to)) return { outside: to };
  return null;
}

module.exports = { WHENS, WHEN_WORDS, pickRoute, knownReceiver, noRouteYet };
