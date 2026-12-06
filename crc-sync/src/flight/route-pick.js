'use strict';

// Which transfer route an offer or a frequency change takes (docs/wip/DES-STATE-MODEL.md §6.4; H205, H212, H213;
// STATE-MODEL-PLAN-S1 Task 7; questions.md Q18). Used by control's `offer` and by the effects (Task 13 rows 13-15).
//   candidates   the routes from `from` to the Position or outside agency `to`
//   args.when    given: only those with that `when`
//   implied      else, when the flight's facts imply a `when` (IMPLIED below) and a candidate has it: those
//   plain        else the candidates without a `when`; if none has no `when`, all of them
// 0 → NO_ROUTE (a frequency change is then frequency only, H212); 1 → the route; more → CHOOSE with the candidates
// (never a first match, DES §2). `when` words are code (DES §6.4): new ones are added here.

const { refuse } = require('./refusal.js');

/** when -> does the flight's state imply it. */
const IMPLIED = Object.freeze({
  GO_AROUND: (flight) => flight?.facts?.pattern?.state === 'GO_AROUND',
  SFA: () => false,
});
const WHENS = Object.freeze(Object.keys(IMPLIED));

const triggerText = (t) => (t === null || t === undefined ? null
  : typeof t === 'string' ? t : Object.entries(t).map(([k, v]) => `${k} ${v}`).join(' '));

/** A route as the controller picks it: `AP when SFA at onFinalNm 3`. */
function describeRoute(r) {
  const at = triggerText(r.controlAt);
  return `${r.to ?? r.outside}${r.when ? ` when ${r.when}` : ''}${at ? ` at ${at}` : ''}`;
}

/** The routes from `from` to the Position or outside agency `to`. */
function routesTo(lookups, from, to) {
  return lookups.routes(from).filter(r => r.to === to || r.outside === to);
}

/**
 * @param {{ from: string, to: string, when?: string, flight?: object|null }} q
 * @param {{ lookups: object }} ctx
 * @returns {{ route: object } | { refusal: 'NO_ROUTE'|'CHOOSE'|'BAD_ARGS' }}
 */
function pickRoute({ from, to, when, flight = null }, ctx) {
  if (when !== undefined && !WHENS.includes(when)) return refuse('BAD_ARGS', { detail: `unknown when ${when}` });
  const all = routesTo(ctx.lookups, from, to);
  let sel;
  if (when !== undefined) sel = all.filter(r => r.when === when);
  else {
    const implied = WHENS.find(w => IMPLIED[w](flight) && all.some(r => r.when === w));
    if (implied) sel = all.filter(r => r.when === implied);
    else {
      const plain = all.filter(r => r.when === undefined || r.when === null);
      sel = plain.length ? plain : all;
    }
  }
  if (sel.length === 0) return refuse('NO_ROUTE', { detail: `no route from ${from} to ${to}${when ? ` when ${when}` : ''}` });
  if (sel.length > 1) return refuse('CHOOSE', { candidates: sel.map(describeRoute) });
  return { route: sel[0] };
}

/** `to` names a Position, or an outside agency a route from `from` names (questions.md Q18). */
function knownReceiver(lookups, from, to) {
  if (lookups.isPosition(to)) return { position: to };
  if (from && lookups.routes(from).some(r => r.outside === to)) return { outside: to };
  return null;
}

module.exports = { WHENS, pickRoute, knownReceiver, describeRoute };
