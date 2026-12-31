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

const EFFORT = 150_000; // as in tows.js

const repaired = (deck, now) => Object.keys(deck.jets).filter(s => deck.jets[s].mark === 'DOWN' && Number.isFinite(deck.jets[s].fixedAt) && now >= deck.jets[s].fixedAt);

/** Whether it gets below from where it stands now. */
const goesDown = (deck, side, use, now) => T.startOf({ ...deck, jets: { ...deck.jets, [side]: { ...deck.jets[side], isBelow: true, to: null, queue: 0 } } }, side, use, now, { effort: { left: EFFORT } }) !== null;

const broken = (deck) => Object.keys(deck.jets).filter(s => R.isIdle(deck.jets[s]) && deck.jets[s].mark === 'DOWN' && !deck.jets[s].isByHand);
/** Who goes below first so that this one can: one of those on the elevator it gets to, or itself. Null: it is shut in and waits until others have left; nobody is sent who cannot get away himself. */
function firstFor(deck, side, use, now) {
  const lift = T.liftReached(deck, side, use);
  if (!lift) return null;
  const first = lift.sides.find(s => !deck.jets[s].isBelow && goesDown(deck, s, use, now));
  return first || lift.sides.every(s => deck.jets[s].isBelow) ? { first: first ?? side, isOnOthers: lift.sides.length > 0 } : null;
}

/** One parked jet is all that keeps it from an elevator: that one goes below first, as those on the elevator do. Null: more than one, or it is not shut in. */
function shutterOf(deck, side, use, now) {
  const { at } = deck.jets[side], ones = Object.keys(deck.jets).filter(s => s !== side && R.isIdle(deck.jets[s]) && !deck.jets[s].isByHand).sort((a, b) => G.gap(deck.jets[a].at, at) - G.gap(deck.jets[b].at, at));
  const without = (s) => { const { [s]: _, ...jets } = deck.jets; return { ...deck, jets }; };
  return ones.find(s => T.liftReached(without(s), side, use)?.sides.length === 0 && goesDown(without(s), side, use, now) && goesDown(deck, s, use, now)) ?? null;
}

/** For an elevator that is away it waits, before others are sent off the one they are parked on. */
function lowerBroken(deck, use, now) {
  const isAway = Object.values(deck.lifts).some(l => l.state !== 'AT_DECK'), next = broken(deck).map(s => firstFor(deck, s, use, now)).find(n => n && !(n.isOnOthers && isAway));
  if (next) return ['lower', { side: next.first }];
  for (const s of isAway ? [] : broken(deck)) { const first = shutterOf(deck, s, use, now); if (first) return ['lower', { side: first }]; }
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

/** None comes up while a broken one can get below: it would take the place that was cleared for that. */
const stockMove = (deck, use, now, isStill) => (isStill ? lowerBroken(deck, use, now) : null) ?? (broken(deck).some(s => firstFor(deck, s, use, now)) ? null : raiseReady(deck, use, now));

module.exports = { stockMove, repaired };
