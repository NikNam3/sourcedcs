'use strict';

// Which jets are worth their place on deck while there is time for it (docs/adr/0232): a broken one goes below, a ready one comes up. Pure; a Deck is room.js's.
//   stockMove(deck, use) -> [kind, args] of deckJets, or null: it is as it should be. One step each call; the caller asks when nothing flies or is towed.
//   repaired(deck, now)     the sides whose repair is over
// On deck a jet can fly, and takes the room everybody works in: more than FULL, the players' and the spots kept for them with it, are worth less than the room (CNA, USS Nimitz' surge of 1997:
// she worked best with about 25). A jet HANDLER put somewhere stays.

const R = require('./room.js');
const T = require('./tows.js');
const { nextPlaces, FULL } = require('./layout.js');

const FLIES = Object.freeze(['FA18', 'F14', 'S3']); // what comes up by itself; a Hawkeye takes the room of two, a helicopter has its own spot

const repaired = (deck, now) => Object.keys(deck.jets).filter(s => deck.jets[s].mark === 'DOWN' && Number.isFinite(deck.jets[s].fixedAt) && now >= deck.jets[s].fixedAt);

/** One that is shut in waits until others have left. */
function lowerBroken(deck, use) {
  for (const side of Object.keys(deck.jets).filter(s => R.isIdle(deck.jets[s]) && deck.jets[s].mark === 'DOWN' && !deck.jets[s].isByHand)) {
    const lift = T.liftReached(deck, side, use);
    if (lift) return ['lower', { side: lift.sides.find(s => !deck.jets[s].isBelow) ?? side }]; // those on it first
  }
  return null;
}

function raiseReady(deck, use) {
  if (deck.setFor !== 'LAUNCH' || Object.values(deck.jets).some(j => j.state === 'STANDING' && j.isBelow)) return null; // those that land need the room, one that goes below the elevator
  const all = Object.entries(deck.jets), isComing = ([, j]) => j.state === 'HANGAR' && j.lift !== null && !j.isBelow;
  const count = deck.plan.keep.LAUNCH.length + R.standing(deck).length + all.filter(isComing).length;
  const [side] = all.find(([, j]) => j.state === 'HANGAR' && j.lift === null && j.mark === null && !j.isByHand && FLIES.includes(j.type)) ?? [];
  const coming = all.filter(isComing).length;
  if (side === undefined || count >= FULL || nextPlaces(deck, deck.jets[side].type, coming + 1).length <= coming) return null;
  return T.liftToRaise(deck, use) ? ['raise', { side }] : null;
}

const stockMove = (deck, use) => lowerBroken(deck, use) ?? raiseReady(deck, use);

module.exports = { stockMove, repaired };
