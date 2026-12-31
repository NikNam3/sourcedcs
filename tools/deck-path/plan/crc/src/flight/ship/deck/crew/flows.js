'use strict';

// The flows of the deck's jobs (flows.json, which the pages of docs/superpowers/specs/2026-12-30-deck-crew-state-machines draw too) and the check that they hold. Pure.
//   FLOWS { id: { id, name, start, steps: { step: Step } } }
//   Step { act, …, next, late: { min, next, counts } }    act: go { who, where } · work { who, thing, state } · signal { who, what } · hand { who, to } · assign { who, jet } · call { flow, with } ·
//                                                         ask { question, look, yes, no } · wait { until, look } · end
//   look { of, is }    whose state on the board, and what it has to be: a state, or `value: what it is`
//   problemsOf(flows)  [text]: an arrow to nowhere, a step nobody reaches, a flow that never ends or calls itself, a wait for a pilot without a limit

const LIST = require('./flows.json');

const ACTIONS = Object.freeze(['go', 'work', 'signal', 'hand', 'assign']);
const ACTS = Object.freeze([...ACTIONS, 'call', 'ask', 'wait', 'end']);
const PILOTS = Object.freeze(['A', 'Z']);              // his jet, his clearance
const SHORT = Object.freeze(['over to the director']); // a sign that ends by itself
const FLOWS = Object.freeze(Object.fromEntries(LIST.map(f => [f.id, f])));

const arrowsOf = (s) => [s.next, s.yes, s.no, s.late?.next].filter(x => x !== undefined);
const isOnPilot = (s) => (s.act === 'wait' && PILOTS.includes(s.look.of)) || (s.act === 'signal' && !SHORT.includes(s.what));

function reached({ start, steps }) {
  const got = new Set(), todo = [start];
  while (todo.length) { const k = todo.pop(); if (got.has(k) || !steps[k]) continue; got.add(k); todo.push(...arrowsOf(steps[k])); }
  return got;
}
function ending({ steps }) {
  const ends = new Set(Object.keys(steps).filter(k => steps[k].act === 'end'));
  for (let n = -1; n !== ends.size;) { n = ends.size; for (const k of Object.keys(steps)) if (arrowsOf(steps[k]).some(x => ends.has(x))) ends.add(k); }
  return ends;
}
function isCircular(flows, id, above = []) {
  return above.includes(id) || Object.values(flows[id]?.steps ?? {}).some(s => s.act === 'call' && isCircular(flows, s.flow, [...above, id]));
}

function problemsOf(flows) {
  return Object.values(flows).flatMap((f) => {
    const got = reached(f), ends = ending(f), out = Object.entries(f.steps).flatMap(([k, s]) => [
      !ACTS.includes(s.act) && 'no such action', arrowsOf(s).some(n => !f.steps[n]) && 'arrow to nowhere', s.act !== 'end' && !arrowsOf(s).length && 'no arrow', !got.has(k) && 'never reached', !ends.has(k) && 'never comes to an end',
      s.act === 'call' && !flows[s.flow] && 'no such flow', isOnPilot(s) && !s.late && 'waits for a pilot without a limit',
    ].filter(Boolean).map(what => `${f.id}.${k}: ${what}`));
    return isCircular(flows, f.id) ? [...out, `${f.id}: calls itself`] : out;
  });
}

module.exports = { FLOWS, ACTIONS, problemsOf };
