'use strict';

// The elevators of a flight deck: which one a jet goes below from and comes up with, and what is on it (state page J, B, E). Pure; a Deck is room.js's, `use` deck-use.js's.
//   liftPlaces(deck, side, use)   the places on elevators it goes below from now, the best first; its own when it stands on one. liftFor(…)  the first, or null: none is free now
//   hasLift(deck, side)        whether it could ever go below as the others stand: on one it may stand on already it waits for the one beside it · isKept(deck, no)   the spot DCS gives the next player is on it: it carries nobody, down or up
//   liftToRaise(deck, use, isCrossed)   { lift, at } the one the next jet comes up with, or null: one that is down or goes there and has room, else one with nothing on it; `isCrossed(no)`: a tow is still to roll over it (tows.js)
//   · liftsToClear(deck, use)   [{ places, sides }] those on it have to go first
//   onLift(deck, no)           { sides, isPlayer, isAwaited } · liftUse(deck, use, no)
//   standsOn(deck, side, no) · isOnLift(deck, p) · isNearLift(deck, p, no) · isGoingDown(deck, p, side)   it is on an elevator another one goes below with
//   boarded(deck, side?)       the elevators that go down next: people keep off them
//   besideOn(deck, no)         who stands over its opening and does not go below with it (opening.js) · shutLifts(deck, to)
// Numbers are ours.

const G = require('./geometry.js');
const P = require('./opening.js');
const R = require('./room.js');
const { wheelsOf } = require('./way-room.js');
const { TYPES } = require('./types.js');

const DOWN_MS = 20_000;       // measured in DCS, from the order until it stands
const UP_MS = 27_000;
const ON_LIFT_M = 12;

const placeOf = (deck, name) => G.placeAt(deck.plan, name);
const middleOf = (deck, no) => { const [a, b] = deck.plan.elevators[no].places.map(n => placeOf(deck, n)); return { f: (a.f + b.f) / 2, r: (a.r + b.r) / 2 }; };
const isNearLift = (deck, p, no) => G.gap(p, middleOf(deck, no)) < ON_LIFT_M;
/** All its wheels are on it: it rides as it stands. */
const isWhollyOn = (deck, no, p) => wheelsOf(p).every(w => G.isInside(deck.plan.elevators[no].opening, w));
/** Whether that point is on an elevator. */
/** One whose middle is a little further off still stands over the opening. */
const standsOn = (deck, side, no) => isNearLift(deck, deck.jets[side].at, no) || (deck.jets[side].state === 'STANDING' && P.standsOver(deck, no, { ...deck.jets[side].at, type: deck.jets[side].type }));
const isOnLift = (deck, p) => Object.keys(deck.plan.elevators).some(no => isNearLift(deck, p, no));

/** Whether somebody waits there to go below, or is on the way there for it: one put beside him would keep the elevator up for ever. */
function isGoingDown(deck, p, side) {
  const lift = Object.keys(deck.plan.elevators).find(no => isNearLift(deck, p, no));
  const isTo = (no) => Object.entries(deck.jets).some(([s, j]) => s !== side && j.isBelow && [j.at, j.to].some(q => q !== null && isNearLift(deck, q, no)));
  return (lift !== undefined && isTo(lift)) || Object.keys(deck.plan.elevators).some(no => no !== lift && P.standsOver(deck, no, { ...p, type: deck.jets[side]?.type }) && isTo(no));
}

const FLOWN = Object.keys(TYPES).filter(type => TYPES[type].isFlown); // nobody knows what the next player takes, and a wide one gets another spot
/** By where each really is: a spot that somebody is only planned for, or towed to, is free when a player comes. */
const asDcsSees = (deck) => ({ ...deck, jets: Object.fromEntries(Object.entries(deck.jets).filter(([, j]) => ['STANDING', 'RIDING'].includes(j.state)).map(([s, j]) => [s, { ...j, to: null }])) });
const nextSpots = (deck) => FLOWN.map(type => R.nextSpot(deck, type)).filter(no => no !== null);
/** The spot DCS gives the next player, whatever he flies, is on it: it carries nothing. Nor where that spot would be on it once those that stand there have gone below: he would appear over the hole.
 *  With every spot taken nobody can appear, and any may carry: else nobody would ever get off a full deck. */
function isKept(deck, no) {
  const now = asDcsSees(deck), its = deck.plan.elevators[no].places.map(Number), next = nextSpots(now), jets = Object.fromEntries(Object.entries(now.jets).filter(([side]) => !standsOn(deck, side, no)));
  return next.length > 0 && [...next, ...nextSpots({ ...now, jets })].some(n => its.includes(n));
}

function hasLift(deck, side) {
  const isStaying = ([s, j]) => s !== side && R.isCold(j) && !j.isBelow && j.state !== 'RIDING', isNear = (p, no) => isNearLift(deck, p, no);
  const isFree = (no) => !Object.entries(deck.jets).filter(isStaying).some(([, j]) => isNear(R.goalOf(j), no) || P.standsOver(deck, no, { ...R.goalOf(j), type: j.type }));
  return Object.keys(deck.plan.elevators).some(no => !isKept(deck, no) && !P.standingOver(deck, no).some(o => o.unit !== undefined) && (standsOn(deck, side, no) || isFree(no)));
}

/** The elevators that can be cleared for those that go below: no player on it, nobody HANDLER put there, in the landing area only where `use` says that is closed; the one with the fewest on it first. */
function liftsToClear(deck, use = null) {
  const over = (no) => P.standingOver(deck, no), on = (no) => over(no).flatMap(({ side }) => side ?? []);
  const isFit = (no) => !isKept(deck, no) && (!deck.plan.elevators[no].isInLandingArea || use?.isLandingAreaClosed === true) && over(no).every(({ side }) => side && !deck.jets[side].isByHand);
  return Object.keys(deck.plan.elevators).filter(isFit).sort((a, b) => on(a).length - on(b).length || b - a).map(no => ({ places: deck.plan.elevators[no].places, sides: on(no) }));
}

function onLift(deck, no) {
  const isNear = (p) => p !== null && isNearLift(deck, p, no), all = Object.entries(deck.jets);
  return { sides: all.filter(([, j]) => j.state === 'STANDING' && isNear(j.at)).map(([side]) => side), isPlayer: deck.units.some(isNear), isAwaited: all.some(([, j]) => j.state === 'TOWED' && isNear(j.to)) };
}

/** The elevators at the deck with only such on them as go below: nobody else stays on those. `side`: one of its own team works there. */
const boarded = (deck, side) => Object.keys(deck.lifts).filter((no) => {
  const jet = deck.jets[side], { sides } = deck.lifts[no].state === 'AT_DECK' ? onLift(deck, no) : { sides: [] };
  return sides.length > 0 && sides.every(s => deck.jets[s].isBelow && deck.jets[s].queue === null) && ![jet?.at, jet?.to].some(p => p && isNearLift(deck, p, no));
});

/** Elevators that may go now. */
function liftsOf(deck, use) {
  const isShut = (no) => deck.plan.elevators[no].isInLandingArea === true && !use.isLandingAreaClosed;
  return Object.keys(deck.plan.elevators).filter(no => deck.lifts[no].state === 'AT_DECK' && !isShut(no) && !isKept(deck, no)).sort((a, b) => a - b);
}

/** Who stands over its opening but those that go below with it: [{ side } or { unit }]. */
function besideOn(deck, no) {
  const { sides } = onLift(deck, no);
  return P.standingOver(deck, no).filter(({ side }) => !(side && sides.includes(side) && deck.jets[side].isBelow));
}

/** Whether elevator `no` is free to go: { by: [{ side } or { unit }] on it, over it or on their way to it, isShut: aircraft land over it, isKept: the next player's spot is on it }. */
function liftUse(deck, use, no) {
  const isNear = (p) => p !== null && isNearLift(deck, p, no);
  const over = P.standingOver(deck, no), isIn = ([side, j]) => over.some(o => o.side === side) || isNear(j.to);
  const cold = Object.entries(deck.jets).filter(([, j]) => R.isCold(j) && j.state !== 'RIDING').filter(isIn).map(([side]) => ({ side }));
  const { isInLandingArea = false } = deck.plan.elevators[no];
  return { by: [...cold, ...over.filter(o => o.side === undefined)], isShut: isInLandingArea && !use.isLandingAreaClosed, isKept: isKept(deck, no) };
}

/** An elevator that is away and comes back empty: jets set off for it already, and wait before the hole (waitsAt). */
function isComingEmpty(deck, no, use) {
  if (!['AT_HANGAR', 'GOING_UP'].includes(deck.lifts[no].state) || isKept(deck, no) || (deck.plan.elevators[no].isInLandingArea && !use.isLandingAreaClosed)) return false;
  return !Object.values(deck.jets).some(j => j.lift === no && !(j.state === 'HANGAR' && j.isBelow));
}
const liftsToGo = (deck, use) => [...liftsOf(deck, use), ...Object.keys(deck.lifts).filter(no => isComingEmpty(deck, no, use))];

/** The places on elevators it goes below from now, the best first. */
function liftPlaces(deck, side, use) {
  const asIs = { ...deck, jets: Object.fromEntries(Object.entries(deck.jets).map(([s, j]) => [s, j.state === 'STANDING' && j.queue !== null ? { ...j, to: null } : j])) }; // one that only waits to be put on it comes after those that go below
  const out = [], { at } = deck.jets[side], isGoalOfOther = (no) => Object.entries(deck.jets).some(([s, j]) => s !== side && !j.isBelow && j.to !== null && (j.state === 'TOWED' || j.isByHand) && (isNearLift(deck, j.to, no) || P.standsOver(deck, no, { ...j.to, type: j.type })));
  for (const no of liftsToGo(deck, use).sort((a, b) => G.gap(at, middleOf(deck, a)) - G.gap(at, middleOf(deck, b)))) {
    const { sides } = onLift(deck, no);
    if (besideOn(deck, no).some(o => o.side !== side && deck.jets[o.side]?.isBelow !== true) || isGoalOfOther(no)) continue; // one that goes below too joins it: else each waits for the other
    if (sides.includes(side) && isWhollyOn(deck, no, at)) return [at];
    const free = deck.plan.elevators[no].places.map(n => placeOf(deck, n)).find(p => R.isRoom(asIs, p, side));
    if (free) out.push(free);
  }
  return out;
}
const liftFor = (deck, side, use) => liftPlaces(deck, side, use)[0] ?? null;

/** One that is on its way down, or down, with room for one more. Those it takes below roll off first. */
const liftToJoin = (deck, use) => Object.keys(deck.lifts).find(no => ['GOING_DOWN', 'AT_HANGAR'].includes(deck.lifts[no].state) && !isKept(deck, no) && !P.standingOver(deck, no).length && (use.isLandingAreaClosed || !deck.plan.elevators[no].isInLandingArea)
  && Object.values(deck.jets).filter(j => j.lift === no && !j.isBelow).length < deck.plan.elevators[no].places.length);

function liftToRaise(deck, use, isCrossed = () => false) {
  const join = liftToJoin(deck, use);
  if (join !== undefined) return { lift: join, at: placeOf(deck, deck.plan.elevators[join].places[0]) };
  for (const no of liftsOf(deck, use).filter(n => !isCrossed(n))) {
    const { isAwaited } = onLift(deck, no);
    const place = deck.plan.elevators[no].places[0];
    if (!P.standingOver(deck, no).length && !isAwaited && R.isRoom(deck, placeOf(deck, place))) return { lift: no, at: placeOf(deck, place) };
  }
  return null;
}

/** Elevators that are not up, but the one that one goes below with: it waits for that. */
const shutLifts = (deck, to) => Object.keys(deck.lifts).filter(no => deck.lifts[no].state !== 'AT_DECK' && !(to && isNearLift(deck, to, no)));

module.exports = { DOWN_MS, UP_MS, ON_LIFT_M, placeOf, middleOf, isNearLift, standsOn, isOnLift, isGoingDown, isKept, hasLift, liftsToClear, onLift, boarded, besideOn, liftsOf, liftUse, liftPlaces, liftFor, liftToRaise, shutLifts };
