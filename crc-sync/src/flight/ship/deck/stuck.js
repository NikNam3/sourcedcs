'use strict';

// What is done when jets wait, nothing rolls and none of them finds a way (docs/adr/0235): there is always a next move, or the panel says NO WAY for good. Pure, and slow.
//   unstick(deck, use, now)   { side, to, way } a tow that can begin after all · { moves } other goals for some, for `park` · null: nothing helps, or it is not the time to ask
// First every one that waits is tried in full. If one would get away but for a catapult that launches or a landing area that is READY, all wait: that opens again. Then one that finds no place on deck goes below. Then one that is parked goes elsewhere, where without it alone one gets out.

const T = require('./tows.js');
const G = require('./geometry.js');
const { findWay } = require('./way.js');

const NEAR_M = 22; // who is farther away shuts nobody in
const EVERY_S = 30; // so long nothing has moved, as a rule, when it is asked: each that waits had its turn twice

const isStillFor = (deck) => Object.values(deck.jets).every(j => !['TOWED', 'RIDING'].includes(j.state)) && Object.values(deck.lifts).every(l => l.state === 'AT_DECK');

/** One that is parked where it may stay, and without which alone one that waits gets out: it goes elsewhere, or below. */
function makeWay(deck, waiting, use, now) {
  const { plan, jets } = deck, up = Object.keys(jets).filter(s => jets[s].state === 'STANDING'), [f, r, h] = plan.open;
  for (const side of waiting) {
    const { at, type } = jets[side], near = up.filter(s => jets[s].queue === null && !jets[s].isByHand && G.gap(jets[s].at, at) < NEAR_M).sort((a, b) => G.gap(jets[a].at, at) - G.gap(jets[b].at, at));
    for (const other of near) {
      const others = [...up.filter(s => s !== side && s !== other).map(s => ({ ...jets[s].at, type: jets[s].type, side: s })), ...deck.units];
      if (!findWay({ plan, from: at, to: { f, r, h }, type, others, isShut: () => false })) continue;
      const as = (more) => ({ ...deck, jets: { ...jets, [other]: { ...jets[other], queue: 0, ...more } } }), found = T.startOf(as({ to: jets[other].at }), other, use, now, true);
      if (found && G.gap(found.to, jets[other].at) >= NEAR_M) return { moves: [{ side: other, to: found.to }] };
      if (T.startOf(as({ to: null, isBelow: true }), other, use, now, true)) return { moves: [{ side: other, to: null }] };
    }
  }
  return null;
}

function unstick(deck, use, now) {
  if (Math.floor(now / 1000) % EVERY_S !== EVERY_S - 1 || !isStillFor(deck)) return null;
  const waiting = Object.keys(deck.jets).filter(s => deck.jets[s].queue !== null).sort((a, b) => deck.jets[a].queue - deck.jets[b].queue);
  for (const side of waiting) {
    const found = T.startOf(deck, side, use, now, true);
    if (found) return { side, ...found };
  }
  const opened = { ...use, isLandingAreaReady: false, launching: [] };
  if ((use.isLandingAreaReady || use.launching.length) && waiting.some(side => T.startOf(deck, side, opened, now, true))) return null;
  for (const side of waiting.filter(s => T.isFree(deck.jets[s]))) {
    const below = { ...deck, jets: { ...deck.jets, [side]: { ...deck.jets[side], isBelow: true, to: null } } };
    if (!T.startOf(below, side, use, now, true)) continue;
    const found = T.startOf(deck, side, use, now, true, Infinity); // before it goes below, every place in full: that takes seconds
    return found ? { side, ...found } : { moves: [{ side, to: null }] };
  }
  return makeWay(deck, waiting, use, now);
}

module.exports = { unstick };
