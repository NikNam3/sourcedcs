'use strict';

// What is done when jets wait, nothing rolls and none of them finds a way (docs/adr/0235, 0239): the planner settles the rest of the respot anew from the deck as it is. Pure, and slow.
//   unstick(deck, use, now)   { side, to, way } a tow that can begin after all · { moves } where all go now, for `park` · null: it is only the catapults or the landing area they wait for, or nothing helps

const T = require('./tows.js');
const { settle } = require('./respot/settle.js');

const isStillFor = (deck) => Object.values(deck.jets).every(j => j.state !== 'TOWED' && j.state !== 'RIDING') && Object.values(deck.lifts).every(l => l.state === 'AT_DECK');

function unstick(deck, use, now) {
  const waiting = Object.keys(deck.jets).filter(s => deck.jets[s].queue !== null);
  if (!waiting.length || !isStillFor(deck)) return null;
  const opened = { ...use, isLandingAreaReady: false, launching: [] };
  if ((use.isLandingAreaReady || use.launching.length) && waiting.some(side => T.startOf(deck, side, opened, now))) return null;
  const jets = Object.fromEntries(Object.entries(deck.jets).map(([s, j]) => [s, j.queue !== null && !j.isByHand ? { ...j, to: null, queue: null, isBelow: false, then: null } : j])); // where they stand
  const moves = settle({ ...deck, jets }, deck.setFor, { isWhole: true });
  return moves.length ? { moves } : null;
}

module.exports = { unstick };
