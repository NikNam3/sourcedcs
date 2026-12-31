'use strict';

// Whether anybody can still get below (docs/adr/0235): an elevator under a jet, or with the next player's spot on it, carries nothing, and those that wait to go below would wait for ever. Pure; a Deck is room.js's.
//   carries(deck, use)               the elevators that could take a jet below as all stand once the tows under way are over, up or not
//   waitsBelow(deck)                 the sides that wait to go below and stand on no elevator
//   shutsLast(deck, side, to, use)   some wait to go below, and with that one parked there no elevator would carry any more; where none does as it is: it would stand over one
//   overOne(deck, use)               [{ no, sides }] elevators that are stood over, the fewest first: without those `sides`, all of whom may be moved, some elevator carries again
//   without(deck, sides) · parkedAt(deck, side, to)   the deck then

const P = require('./opening.js');
const L = require('./lifts.js');

/** All that stand or are towed, where they will be. One that waits is where it is. */
const settled = (deck) => ({ ...deck, jets: Object.fromEntries(Object.entries(deck.jets).map(([s, j]) => [s, j.state === 'TOWED' && !j.isBelow ? { ...j, state: 'STANDING', at: j.to, to: null } : j])) });
const without = (deck, sides) => ({ ...deck, jets: Object.fromEntries(Object.entries(deck.jets).filter(([s]) => !sides.includes(s))) });
const parkedAt = (deck, side, to) => ({ ...deck, jets: { ...deck.jets, [side]: { ...deck.jets[side], state: 'STANDING', at: to, to: null, queue: null, isBelow: false } } });

const isStaying = (deck) => ({ side }) => side === undefined || !deck.jets[side].isBelow;
const isShut = (deck, no, use) => deck.plan.elevators[no].isInLandingArea === true && !use.isLandingAreaClosed;
const carrying = (deck, use) => Object.keys(deck.lifts).filter(no => !isShut(deck, no, use) && !P.standingOver(deck, no).some(isStaying(deck)) && !L.isKept(deck, no));
const carries = (deck, use) => carrying(settled(deck), use);

const waitsBelow = (deck) => Object.keys(deck.jets).filter(s => { const j = deck.jets[s]; return j.state === 'STANDING' && j.isBelow && j.queue !== null && !L.isOnLift(deck, j.at); });

function shutsLast(deck, side, to, use) {
  if (!waitsBelow(deck).some(s => s !== side)) return false;
  const all = without(settled(deck), [side]), jet = { ...to, type: deck.jets[side].type };
  if (!carrying(all, use).length) return Object.keys(deck.lifts).some(no => P.standsOver(deck, no, jet));
  return !carrying({ ...all, jets: { ...all.jets, [side]: parkedAt(deck, side, to).jets[side] } }, use).length;
}

function overOne(deck, use) {
  const all = settled(deck), isMovable = ({ side }) => side !== undefined && deck.jets[side].state === 'STANDING' && !deck.jets[side].isByHand;
  return Object.keys(deck.lifts).map(no => ({ no, over: P.standingOver(all, no).filter(isStaying(all)) })).filter(({ over }) => over.length && over.every(isMovable))
    .map(({ no, over }) => ({ no, sides: over.map(o => o.side) })).filter(({ sides }) => carrying(without(all, sides), use).length).sort((a, b) => a.sides.length - b.sides.length);
}

module.exports = { carries, waitsBelow, shutsLast, overOne, without, parkedAt };
