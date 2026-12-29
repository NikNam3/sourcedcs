'use strict';

// The elevators of a flight deck: which one a jet goes below from and comes up with, and what is on it (state page J, B, E). Pure; a Deck is room.js's, `use` deck-use.js's.
//   liftPlaces(deck, side, use)   the places on elevators it goes below from now, the best first; its own when it stands on one. liftFor(…)  the first, or null: none is free now
//   hasLift(deck, side)        whether it could ever go below as the others stand: on one it may stand on already it waits for the one beside it · isKept(deck, no, setFor)   a spot on it is kept for players: it carries nobody, down or up
//   liftToRaise(deck, use, isCrossed)   { lift, at } the one the next jet comes up with, or null: one that is down or goes there and has room, else one with nothing on it; `isCrossed(no)`: a tow is still to roll over it (tows.js)
//   · liftsToClear(deck, setFor)   [{ places, sides }] those on it have to go first
//   onLift(deck, no)           { sides, isPlayer, isAwaited } · liftUse(deck, use, no)
//   isOnLift(deck, p) · isNearLift(deck, p, no) · isGoingDown(deck, p, side)   it is on an elevator another one goes below with
//   isOverHole(deck, p) · shutLifts(deck, to)
// Numbers are ours.

const G = require('./geometry.js');
const R = require('./room.js');

const DOWN_MS = 20_000;       // measured in DCS, from the order until it stands
const UP_MS = 27_000;
const ON_LIFT_M = 12;
const HOLE_M = 14;            // towards its corners it reaches farther than that: a wheel must not come over the edge

const placeOf = (deck, name) => G.placeAt(deck.plan, name);
const middleOf = (deck, no) => { const [a, b] = deck.plan.elevators[no].places.map(n => placeOf(deck, n)); return { f: (a.f + b.f) / 2, r: (a.r + b.r) / 2 }; };
const isNearLift = (deck, p, no) => G.gap(p, middleOf(deck, no)) < ON_LIFT_M;
/** Whether that point is over an elevator that is not up. */
const isOverHole = (deck, p) => Object.keys(deck.lifts).some(no => deck.lifts[no].state !== 'AT_DECK' && G.gap(p, middleOf(deck, no)) < HOLE_M);

/** Whether that point is on an elevator. */
const isOnLift = (deck, p) => Object.keys(deck.plan.elevators).some(no => isNearLift(deck, p, no));

/** Whether somebody waits there to go below, or is on the way there for it: one put beside him would keep the elevator up for ever. */
function isGoingDown(deck, p, side) {
  const lift = Object.keys(deck.plan.elevators).find(no => isNearLift(deck, p, no));
  return lift !== undefined && Object.entries(deck.jets).some(([s, j]) => s !== side && j.isBelow && [j.at, j.to].some(q => q !== null && isNearLift(deck, q, lift)));
}

const isKept = (deck, no, setFor = deck.setFor) => deck.plan.elevators[no].places.some(n => deck.plan.keep[setFor].includes(Number(n)));

function hasLift(deck, side) {
  const isStaying = ([s, j]) => s !== side && R.isCold(j) && !j.isBelow && j.state !== 'RIDING', isNear = (p, no) => isNearLift(deck, p, no);
  return Object.keys(deck.plan.elevators).some(no => !isKept(deck, no) && !deck.units.some(u => isNear(u, no)) && (isNear(deck.jets[side].at, no) || !Object.entries(deck.jets).filter(isStaying).some(([, j]) => isNear(R.goalOf(j), no))));
}

/** The elevators that can be cleared for those that go below: no player on it, nobody HANDLER put there, not in the landing area; the one with the fewest on it first. */
function liftsToClear(deck, setFor) {
  const on = (no) => Object.keys(deck.jets).filter(s => deck.jets[s].state === 'STANDING' && isNearLift(deck, deck.jets[s].at, no));
  const isFit = (no) => !isKept(deck, no, setFor) && !deck.plan.elevators[no].isInLandingArea && !deck.units.some(u => isNearLift(deck, u, no)) && on(no).every(s => !deck.jets[s].isByHand);
  return Object.keys(deck.plan.elevators).filter(isFit).sort((a, b) => on(a).length - on(b).length || b - a).map(no => ({ places: deck.plan.elevators[no].places, sides: on(no) }));
}

function onLift(deck, no) {
  const isNear = (p) => p !== null && isNearLift(deck, p, no), all = Object.entries(deck.jets);
  return { sides: all.filter(([, j]) => j.state === 'STANDING' && isNear(j.at)).map(([side]) => side), isPlayer: deck.units.some(isNear), isAwaited: all.some(([, j]) => j.state === 'TOWED' && isNear(j.to)) };
}

/** Elevators that may go now. */
function liftsOf(deck, use) {
  const isShut = (no) => deck.plan.elevators[no].isInLandingArea === true && !use.isLandingAreaClosed;
  return Object.keys(deck.plan.elevators).filter(no => deck.lifts[no].state === 'AT_DECK' && !isShut(no) && !isKept(deck, no)).sort((a, b) => a - b);
}

/** Whether elevator `no` is free to go: { by: [{ side } or { unit }] on it or on their way to it, isShut: aircraft land over it, isKept: a spot on it is kept for players }. */
function liftUse(deck, use, no) {
  const isNear = (p) => p !== null && isNearLift(deck, p, no);
  const cold = Object.entries(deck.jets).filter(([, j]) => R.isCold(j) && j.state !== 'RIDING' && ((j.state === 'STANDING' && isNear(j.at)) || isNear(j.to))).map(([side]) => ({ side }));
  const { isInLandingArea = false } = deck.plan.elevators[no];
  return { by: [...cold, ...deck.units.filter(isNear)], isShut: isInLandingArea && !use.isLandingAreaClosed, isKept: isKept(deck, no) };
}

/** An elevator that is away and comes back empty: jets set off for it already, and wait before the hole (waitsAt). */
function isComingEmpty(deck, no, use) {
  if (!['AT_HANGAR', 'GOING_UP'].includes(deck.lifts[no].state) || isKept(deck, no) || (deck.plan.elevators[no].isInLandingArea && !use.isLandingAreaClosed)) return false;
  return !Object.values(deck.jets).some(j => j.lift === no && !(j.state === 'HANGAR' && j.isBelow));
}
const liftsToGo = (deck, use) => [...liftsOf(deck, use), ...Object.keys(deck.lifts).filter(no => isComingEmpty(deck, no, use))];

/** The places on elevators it goes below from now, the best first. */
function liftPlaces(deck, side, use) {
  const out = [], { at } = deck.jets[side], isGoalOfOther = (no) => Object.entries(deck.jets).some(([s, j]) => s !== side && !j.isBelow && j.to !== null && isNearLift(deck, j.to, no));
  for (const no of liftsToGo(deck, use).sort((a, b) => isNearLift(deck, at, b) - isNearLift(deck, at, a))) {
    const { sides, isPlayer } = onLift(deck, no), others = sides.filter(s => s !== side);
    if (isPlayer || others.some(s => !deck.jets[s].isBelow) || isGoalOfOther(no)) continue;
    if (sides.includes(side) && deck.plan.elevators[no].places.includes(G.nameAt(deck.plan, at))) return [at];
    const free = deck.plan.elevators[no].places.map(n => placeOf(deck, n)).find(p => R.isRoom(deck, p, side));
    if (free) out.push(free);
  }
  return out;
}
const liftFor = (deck, side, use) => liftPlaces(deck, side, use)[0] ?? null;

/** One that is on its way down, or down, with room for one more. Those it takes below roll off first. */
const liftToJoin = (deck, use) => Object.keys(deck.lifts).find(no => ['GOING_DOWN', 'AT_HANGAR'].includes(deck.lifts[no].state) && !isKept(deck, no) && (use.isLandingAreaClosed || !deck.plan.elevators[no].isInLandingArea)
  && Object.values(deck.jets).filter(j => j.lift === no && !j.isBelow).length < deck.plan.elevators[no].places.length);

function liftToRaise(deck, use, isCrossed = () => false) {
  const join = liftToJoin(deck, use);
  if (join !== undefined) return { lift: join, at: placeOf(deck, deck.plan.elevators[join].places[0]) };
  for (const no of liftsOf(deck, use).filter(n => !isCrossed(n))) {
    const { sides, isPlayer, isAwaited } = onLift(deck, no);
    const place = deck.plan.elevators[no].places[0];
    if (!sides.length && !isPlayer && !isAwaited && R.isRoom(deck, placeOf(deck, place))) return { lift: no, at: placeOf(deck, place) };
  }
  return null;
}

/** Elevators that are not up, but the one that one goes below with: it waits for that. */
const shutLifts = (deck, to) => Object.keys(deck.lifts).filter(no => deck.lifts[no].state !== 'AT_DECK' && !(to && isNearLift(deck, to, no)));

module.exports = { DOWN_MS, UP_MS, ON_LIFT_M, placeOf, middleOf, isNearLift, isOverHole, isOnLift, isGoingDown, isKept, hasLift, liftsToClear, onLift, liftsOf, liftUse, liftPlaces, liftFor, liftToRaise, shutLifts };
