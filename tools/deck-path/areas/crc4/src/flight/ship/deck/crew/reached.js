'use strict';

// Whether somebody on a flight deck gets to a place on foot or on wheels: not into one shut in between parked jets. Pure.
//   reachedOn(deck, need, from)   p => he gets there from `from`, the tow bars as nothing is said

const G = require('../geometry.js');
const { NEED_M, standingOn } = require('../crew-near.js');
const { at, eachNear, joined, openFor } = require('../foot-grid.js');

const point = ([f, r]) => ({ f, r });
const known = new WeakMap(); // plan -> { need: { key, isReached } }: what stands on deck stands for long, and it is asked every second
function reachedOn(deck, need = NEED_M.person, from = point(deck.plan.teams.rack)) {
  if (!known.has(deck.plan)) known.set(deck.plan, {});
  const all = known.get(deck.plan), key = `${from.f} ${from.r} ${standingOn(deck).map(o => `${o.type} ${o.f} ${o.r} ${o.h}`).join('|')}`;
  if (all[need]?.key !== key) all[need] = { key, isReached: search(deck, need, from) };
  return all[need].isReached;
}
function search(deck, need, from) {
  const blocked = openFor(deck, need, need === NEED_M.person ? 0.5 : need); let start = null;
  eachNear(from, 6, (i) => { if (!blocked[i] && (start === null || G.gap(at(i), from) < G.gap(at(start), from))) start = i; });
  if (start === null) return () => true;
  const seen = joined(blocked, start);
  return (p) => { let is = false; eachNear(p, 0.9, (i) => { is ||= seen[i] === 2; }); return is; };
}

module.exports = { reachedOn };
