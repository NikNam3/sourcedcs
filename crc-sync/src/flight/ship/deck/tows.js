'use strict';

// Tows and elevators of a flight deck: what goes where, how long it takes, what may begin (state page J, B, E). Pure; a Deck is room.js's.
//   respotMoves(deck, setFor, isAuto)   [{ side, to }] in the order they are towed, `to` null: below. Only jets in the way move; a broken one goes below first;
//                                   `isAuto`: those HANDLER put somewhere stay while the deck is set for the same
//   minutesFor(deck, moves)         until they are all done, shared among the tractors · towMs(jet) one tow's time
//   liftFor(deck, side, use)   the place on an elevator it goes below from, or null: none is free now. Its own when it stands on one
//   liftToRaise(deck, use)               { lift, place } with nothing on it, or null
//   startDue(deck, use, now)        { side, to } the next tow that may begin, or null
//   use { isLandingAreaReady, isLandingAreaClosed, launching: [catapult numbers] }
//   isOnLift(deck, p) · isGoingDown(deck, p, side)   it is on an elevator another one goes below with · stopAt(deck, side, now)   where a tow that is stopped leaves the jet
//   onLift(deck, no)                { sides, isPlayer, isAwaited }
// Numbers are ours: a tractor goes a brisk walk.

const G = require('./geometry.js');
const R = require('./room.js');

const TOW_M_PER_MIN = 120;
const TRACTORS = 4;
const BETWEEN_MS = 12_000;
const DOWN_MS = 20_000;       // measured in DCS, from the order until it stands
const UP_MS = 27_000;
const ON_LIFT_M = 12;
const STEP_M = 4;
const MINUTE_MS = 60_000;
const OFF = Object.freeze({ f: Infinity, r: Infinity }); // below

const placeOf = (deck, name) => G.placeAt(deck.plan, name);
const towMs = (jet) => G.lengthOf(G.wayTo(jet.at, jet.to)) / TOW_M_PER_MIN * MINUTE_MS;

const middleOf = (deck, no) => { const [a, b] = deck.plan.elevators[no].places.map(n => placeOf(deck, n)); return { f: (a.f + b.f) / 2, r: (a.r + b.r) / 2 }; };
/** Whether that point is on an elevator. */
const isOnLift = (deck, p) => Object.keys(deck.plan.elevators).some(no => G.gap(p, middleOf(deck, no)) < ON_LIFT_M);

/** Whether somebody waits there to go below, or is on the way there for it: one put beside him would keep the elevator up for ever. */
function isGoingDown(deck, p, side) {
  const lift = Object.keys(deck.plan.elevators).find(no => G.gap(p, middleOf(deck, no)) < ON_LIFT_M);
  return lift !== undefined && Object.entries(deck.jets).some(([s, j]) => s !== side && j.isBelow && [j.at, j.to].some(q => q !== null && G.gap(q, middleOf(deck, lift)) < ON_LIFT_M));
}

function respotMoves(deck, setFor, isAuto = false) {
  const next = { ...deck, setFor }, names = deck.plan.order[setFor], moved = new Map();
  const isWrong = ([, jet]) => ['STANDING', 'TOWED'].includes(jet.state) && !jet.isBelow && !(isAuto && jet.isByHand && setFor === deck.setFor) && !R.isFit(next, R.goalOf(jet));
  const first = setFor === 'LAUNCH' ? (a, b) => a.f - b.f : (a, b) => b.f - a.f; // the farthest from the way of the others
  const wrong = Object.entries(deck.jets).filter(isWrong).sort(([, a], [, b]) => (b.mark === 'DOWN') - (a.mark === 'DOWN') || first(R.goalOf(a), R.goalOf(b)));
  const isFree = (side, p) => !isGoingDown(deck, p, side) && R.standing(deck, side).every(q => G.gap(moved.get(q.side) ?? q, p) >= R.APART_M);
  for (const [side, jet] of wrong) {
    const places = (jet.type === 'E2' ? [...names].reverse() : names).map(n => placeOf(deck, n)); // the wide Hawkeye where there is most room: last
    moved.set(side, jet.mark === 'DOWN' ? OFF : places.find(p => isFree(side, p)) ?? OFF);
  }
  return [...moved].map(([side, to]) => ({ side, to: to === OFF ? null : to }));
}

function minutesFor(deck, moves) {
  const busy = Array(TRACTORS).fill(0);
  for (const { side, to } of moves) {
    const jet = deck.jets[side], goal = to ?? placeOf(deck, deck.plan.elevators[1].places[0]);
    busy.sort((a, b) => a - b);
    busy[0] += G.lengthOf(G.wayTo(jet.at, goal)) / TOW_M_PER_MIN;
  }
  return Math.max(...busy);
}

function onLift(deck, no) {
  const isNear = (p) => p !== null && G.gap(p, middleOf(deck, no)) < ON_LIFT_M, all = Object.entries(deck.jets);
  return { sides: all.filter(([, j]) => j.state === 'STANDING' && isNear(j.at)).map(([side]) => side), isPlayer: deck.units.some(isNear), isAwaited: all.some(([, j]) => j.state === 'TOWED' && isNear(j.to)) };
}

/** Elevators in the order they are used: those with no spot kept for players first. */
function liftsOf(deck, use) {
  const kept = (no) => deck.plan.elevators[no].places.some(n => deck.plan.keep[deck.setFor].includes(Number(n)));
  const isShut = (no) => deck.plan.elevators[no].isInLandingArea === true && !use.isLandingAreaClosed;
  return Object.keys(deck.plan.elevators).filter(no => deck.lifts[no].state === 'AT_DECK' && !isShut(no)).sort((a, b) => kept(a) - kept(b) || a - b).map(no => ({ no, isKept: kept(no) }));
}

/** Where a tow that is broken off leaves it: where it has got to, or the next point of its way with room; its end is its own. */
function stopAt(deck, side, now) {
  const jet = deck.jets[side], way = G.wayTo(jet.at, jet.to), long = G.lengthOf(way);
  for (let m = TOW_M_PER_MIN * (now - jet.since) / MINUTE_MS; m < long; m += STEP_M) {
    const { f, r, h } = G.along(way, m);
    if (R.isRoom(deck, { f, r }, side) && !R.standingAt(deck, { f, r }, side).length) return { f, r, h: ((h % 360) + 360) % 360 };
  }
  return jet.to;
}

function liftFor(deck, side, use) {
  const { at } = deck.jets[side], isGoalOfOther = (no) => Object.entries(deck.jets).some(([s, j]) => s !== side && !j.isBelow && j.to !== null && G.gap(j.to, middleOf(deck, no)) < ON_LIFT_M);
  for (const { no } of liftsOf(deck, use).sort((a, b) => (G.gap(at, middleOf(deck, b.no)) < ON_LIFT_M) - (G.gap(at, middleOf(deck, a.no)) < ON_LIFT_M))) {
    const { sides, isPlayer } = onLift(deck, no), others = sides.filter(s => s !== side);
    if (isPlayer || others.some(s => !deck.jets[s].isBelow) || isGoalOfOther(no)) continue;
    if (sides.includes(side)) return at;
    const free = deck.plan.elevators[no].places.map(n => placeOf(deck, n)).find(p => R.isRoom(deck, p, side));
    if (free) return free;
  }
  return null;
}

function liftToRaise(deck, use) {
  for (const { no, isKept } of liftsOf(deck, use)) {
    const { sides, isPlayer, isAwaited } = onLift(deck, no);
    const place = deck.plan.elevators[no].places[0];
    if (!isKept && !sides.length && !isPlayer && !isAwaited && R.isRoom(deck, placeOf(deck, place))) return { lift: no, at: placeOf(deck, place) };
  }
  return null;
}

/** Whether what is in use, or an elevator that is not up, lies across this way. */
function isWayFree(deck, way, use) {
  const steps = G.stepsOf(way), away = Object.keys(deck.lifts).filter(no => deck.lifts[no].state !== 'AT_DECK').map(no => middleOf(deck, no));
  return !steps.some(p => (use.isLandingAreaReady && G.isInLandingArea(deck.plan, p)) || use.launching.some(no => G.isOnCatapult(deck.plan, p, no)) || away.some(m => G.gap(m, p) < ON_LIFT_M));
}

function startDue(deck, use, now) {
  const towed = Object.values(deck.jets).filter(j => j.state === 'TOWED');
  if (towed.length >= TRACTORS || towed.some(j => now - j.since < BETWEEN_MS)) return null;
  const waiting = Object.keys(deck.jets).filter(s => deck.jets[s].queue !== null).sort((a, b) => deck.jets[a].queue - deck.jets[b].queue);
  for (const side of waiting) {
    const jet = deck.jets[side], to = jet.isBelow ? liftFor(deck, side, use) : jet.to;
    if (to && isWayFree(deck, G.wayTo(jet.at, to), use)) return { side, to };
  }
  return null;
}

module.exports = { TOW_M_PER_MIN, DOWN_MS, UP_MS, respotMoves, minutesFor, towMs, onLift, isOnLift, isGoingDown, stopAt, liftFor, liftToRaise, startDue, placeOf };
