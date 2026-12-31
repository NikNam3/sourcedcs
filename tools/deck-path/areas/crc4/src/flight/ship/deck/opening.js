'use strict';

// The opening an elevator leaves in the flight deck, and who is over it (docs/adr/0235): by the true outlines, a wing or a nose counts. Pure; a Deck is room.js's.
//   isOver(deck, no, jet, m?)     jet { f, r, h, type }: any part of it is over the opening of elevator `no`, or as near to it as nobody is parked beside another
//   isOverAny(deck, jet)          the same of any elevator that is not up: there is a hole
//   standingOver(deck, no)        [{ side } or { unit }] who stands there: cold jets, and those with a pilot (the rescue helicopter too)
// Those on tow are tows.js's: where they are now, and what they still have to roll over.

const O = require('./outline.js');
const { typeOf } = require('./types.js');

const CLEAR_M = 0.6; // as beside one that is parked

const isOver = (deck, no, jet, m = CLEAR_M) => O.isOver(jet, deck.plan.elevators[no].opening, m);
const isAway = (deck, no) => deck.lifts[no].state !== 'AT_DECK';
const isOverAny = (deck, jet, m) => Object.keys(deck.lifts).some(no => isAway(deck, no) && isOver(deck, no, jet, m));

function standingOver(deck, no) {
  const cold = Object.entries(deck.jets).filter(([, j]) => j.state === 'STANDING' && isOver(deck, no, { ...j.at, type: j.type })).map(([side]) => ({ side }));
  return [...cold, ...deck.units.filter(u => isOver(deck, no, { ...u, h: u.h ?? 0, type: typeOf(u.type) })).map(({ unit }) => ({ unit }))];
}

module.exports = { isOver, isOverAny, standingOver, CLEAR_M };
