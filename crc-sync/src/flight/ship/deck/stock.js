'use strict';

// Which jets are worth their place on deck while there is time for it (docs/adr/0232): a broken one goes below, a ready one comes up. Pure; a Deck is room.js's.
//   stockMove(deck, use, now, isStill) -> [kind, args] of deckJets, or null: it is as it should be. One step each call; the caller asks when nothing flies, `isStill` when nothing is towed either.
//                           Jets come up while others roll, with every elevator that is free, two at a time (human, 2026-12-29)
//   repaired(deck, now)     the sides whose repair is over
// On deck a jet can fly, and takes the room everybody works in: more than FULL, the players' and the spots kept for them with it, are worth less than the room (CNA, USS Nimitz' surge of 1997:
// she worked best with about 25). A jet HANDLER put somewhere stays.

const G = require('./geometry.js');
const R = require('./room.js');
const T = require('./tows.js');
const L = require('./lifts.js');
const { nextPlaces, FULL } = require('./layout.js');
const { TYPES } = require('./types.js');

const repaired = (deck, now) => Object.keys(deck.jets).filter(s => deck.jets[s].mark === 'DOWN' && Number.isFinite(deck.jets[s].fixedAt) && now >= deck.jets[s].fixedAt);

/** One that is shut in waits until others have left. */
function lowerBroken(deck, use) {
  for (const side of Object.keys(deck.jets).filter(s => R.isIdle(deck.jets[s]) && deck.jets[s].mark === 'DOWN' && !deck.jets[s].isByHand)) {
    const lift = T.liftReached(deck, side, use);
    if (lift) return ['lower', { side: lift.sides.find(s => !deck.jets[s].isBelow) ?? side }]; // those on it first
  }
  return null;
}

function raiseReady(deck, use, now) {
  if (deck.setFor !== 'LAUNCH' || Object.values(deck.jets).some(j => j.state === 'STANDING' && j.isBelow)) return null; // those that land need the room, one that goes below the elevator
  const all = Object.entries(deck.jets), isComing = ([, j]) => ['HANGAR', 'RIDING'].includes(j.state) && j.lift !== null && !j.isBelow; // each still needs a place, those on the elevator too
  const count = deck.plan.keep.LAUNCH.length + R.standing(deck).length + all.filter(j => isComing(j) && j[1].state === 'HANGAR').length; // one on the elevator stands already
  const ready = all.filter(([, j]) => j.state === 'HANGAR' && j.lift === null && j.mark === null && !j.isByHand && TYPES[j.type].isFlown), coming = all.filter(isComing).length; // a Hawkeye takes the room of two and nobody flies it
  const lift = ready.length && count < FULL ? L.liftToRaise(deck, use, no => T.isCrossed(deck, no, now)) : null;
  if (!lift) return null;
  const far = ([, j]) => (j.at ? G.gap(j.at, lift.at) : 0), [side] = ready.reduce((a, b) => (far(b) < far(a) ? b : a)); // the elevator waits below until it has rolled there
  return nextPlaces(deck, deck.jets[side].type, coming + 1).length > coming ? ['raise', { side }] : null;
}

const stockMove = (deck, use, now, isStill) => (isStill ? lowerBroken(deck, use) : null) ?? raiseReady(deck, use, now);

module.exports = { stockMove, repaired };
