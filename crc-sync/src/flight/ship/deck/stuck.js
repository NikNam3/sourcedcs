'use strict';

// What is done when jets wait, nothing rolls and none of them finds a way (docs/adr/0235): there is always a next move, or the panel says NO WAY for good. Pure, and slow.
//   unstick(deck, use, now, effort?)   { side, to, way } a tow that can begin after all · { moves } other goals for some, for `park` · null: nothing helps, or it is not found yet: it is asked
//                             again a second later and gets farther, for what was not found is remembered (no-way.js)
// First every one that waits is tried in full. If one would get away but for a catapult that launches or a landing area that is READY, all wait: that opens again. Then one that finds no
// place on deck goes below. Then one that is parked goes elsewhere: one of those without whom one that waits gets out, the fewest there are, or one that shuts those in.
// Where not even that helps, one that is in nobody's way stays where it is.

const T = require('./tows.js');
const G = require('./geometry.js');
const { waysNow, isInWay } = require('./layout.js');
const { findOnce } = require('./no-way.js');

const NEAR_M = 22; // who is farther away shuts nobody in
const EVERY_S = 15, FOR_S = 8; // so long nothing has moved, as a rule, before it is asked; and so many seconds one after the other
const EFFORT = 150_000; // as in tows.js

/** An elevator that comes back empty may still be on its way: what goes below next sets off for it already (tows.js). */
const isStillFor = (deck) => Object.values(deck.jets).every(j => j.state !== 'TOWED' && j.state !== 'RIDING');

/** The fewest of `near` without whom it gets out, the nearest first; null: it does not even without all of them. */
function shuttersOf(near, isOutWithout) {
  const last = near.map((_, i) => near.slice(0, i + 1)).find(isOutWithout);
  return last ? last.reduce((gone, s) => { const rest = gone.filter(o => o !== s); return rest.length && isOutWithout(rest) ? rest : gone; }, last) : null;
}

/** One that is parked where it may stay goes elsewhere, or below, so that one that waits gets out: at once, or when the others of those round it have gone too. One of them that is shut in itself is let out first, and so on. */
function makeWay(deck, waiting, use, now, effort) {
  const { plan, jets } = deck, up = Object.keys(jets).filter(s => jets[s].state === 'STANDING'), [f, r, h] = plan.open;
  const shutIn = [...waiting], ways = waysNow(deck); // for all of them the same: a search for each would take seconds
  for (const side of shutIn) { // it grows
    const { at, type } = jets[side], to = (jets[side].queue !== null && !T.isFree(jets[side]) && jets[side].to) || { f, r, h }, far = (s) => Math.min(G.gap(jets[s].at, at), G.gap(jets[s].at, to)); // where HANDLER sent it, or the open deck
    const near = up.filter(s => s !== side && jets[s].queue === null && !jets[s].isByHand && far(s) < NEAR_M).sort((a, b) => far(a) - far(b));
    const isOutWithout = (gone) => effort.left > 0 && findOnce({ plan, towed: [], effort, from: at, to, type, others: [...up.filter(s => s !== side && !gone.includes(s)).map(s => ({ ...jets[s].at, type: jets[s].type, side: s })), ...deck.units], isShut: () => false }, 'out') !== null;
    const shutters = isOutWithout([]) ? [] : shuttersOf(near, isOutWithout) ?? [];
    if (effort.left <= 0) return null; // not known yet who: the next question gets farther
    for (const other of shutters) {
      const as = (more) => ({ ...deck, jets: { ...jets, [other]: { ...jets[other], queue: 0, ...more } } }), found = T.startOf(as({ to: jets[other].at }), other, use, now, { effort, ways });
      if (found && G.gap(found.to, jets[other].at) >= NEAR_M) return { moves: [{ side: other, to: found.to }] };
      if (T.startOf(as({ to: null, isBelow: true }), other, use, now, { effort })) return { moves: [{ side: other, to: null }] };
      if (effort.left <= 0) return null;
      if (!shutIn.includes(other)) shutIn.push(other);
    }
  }
  return null;
}

function unstick(deck, use, now, effort = { left: EFFORT }) {
  if (Math.floor(now / 1000) % EVERY_S < EVERY_S - FOR_S || !isStillFor(deck)) return null;
  const waiting = Object.keys(deck.jets).filter(s => deck.jets[s].queue !== null).sort((a, b) => deck.jets[a].queue - deck.jets[b].queue);
  for (const side of waiting) {
    const found = T.startOf(deck, side, use, now, { effort });
    if (found) return { side, ...found };
    if (effort.left <= 0) return null;
  }
  const opened = { ...use, isLandingAreaReady: false, launching: [] };
  if ((use.isLandingAreaReady || use.launching.length) && waiting.some(side => T.startOf(deck, side, opened, now, { effort }))) return null;
  for (const side of waiting.filter(s => T.isFree(deck.jets[s]))) {
    const below = { ...deck, jets: { ...deck.jets, [side]: { ...deck.jets[side], isBelow: true, to: null } } }, isDown = T.startOf(below, side, use, now, { effort }) !== null;
    const found = isDown ? T.startOf(deck, side, use, now, { effort, thorough: Infinity }) : null; // before it goes below, every place in full
    if (found) return { side, ...found };
    if (effort.left <= 0) return null;
    if (isDown) return { moves: [{ side, to: null }] };
  }
  const made = makeWay(deck, waiting, use, now, effort);
  if (made || effort.left <= 0) return made;
  const side = waiting.find(s => T.isFree(deck.jets[s]) && !isInWay(deck, { ...deck.jets[s], queue: null })), at = side && deck.jets[side].at;
  return side ? { side, to: at, way: [[at, at]] } : null;
}

module.exports = { unstick };
