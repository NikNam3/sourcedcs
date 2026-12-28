'use strict';

// What is done when jets wait, nothing rolls and none of them finds a way (docs/adr/0234): there is always a next move, or the panel says NO WAY for good. Pure, and slow.
//   unstick(deck, use, now)   { side, to, way } a tow that can begin after all · { moves } other goals for some, for `park` · null: nothing helps, or it is not the time to ask
// First every one that waits is tried in full. Then one that finds no place on deck goes below. Then the deck is laid out anew from how it stands: one that shuts the others in goes too.

const T = require('./tows.js');
const { layoutFor } = require('./layout.js');

const EVERY_S = 30; // so long nothing has moved, as a rule, when it is asked: each that waits had its turn twice

const isStillFor = (deck) => Object.values(deck.jets).every(j => !['TOWED', 'RIDING'].includes(j.state)) && Object.values(deck.lifts).every(l => l.state === 'AT_DECK');

function unstick(deck, use, now) {
  if (Math.floor(now / 1000) % EVERY_S !== EVERY_S - 1 || !isStillFor(deck)) return null;
  const waiting = Object.keys(deck.jets).filter(s => deck.jets[s].queue !== null).sort((a, b) => deck.jets[a].queue - deck.jets[b].queue);
  for (const side of waiting) {
    const found = T.startOf(deck, side, use, now, true);
    if (found) return { side, ...found };
  }
  for (const side of waiting.filter(s => T.isFree(deck.jets[s]))) {
    const below = { ...deck, jets: { ...deck.jets, [side]: { ...deck.jets[side], isBelow: true, to: null } } };
    if (T.startOf(below, side, use, now, true)) return { moves: [{ side, to: null }] };
  }
  const moves = waiting.length ? layoutFor(deck, deck.setFor) : [];
  return moves.some(m => deck.jets[m.side].queue === null) ? { moves } : null;
}

module.exports = { unstick };
