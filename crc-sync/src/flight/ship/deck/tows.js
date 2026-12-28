'use strict';

// Tows and elevators of a flight deck: what goes where, how long it takes, what may begin (state page J, B, E). Pure; a Deck is room.js's.
//   respotMoves(deck, setFor, isAuto)   [{ side, to }] in the order they are towed, `to` null: below. Only jets in the way move; a broken one goes below first;
//                                   `isAuto`: those HANDLER put somewhere stay while the deck is set for the same
//                                   Where every elevator would be parked on and some must go below, those on one of them go too
//   minutesFor(deck, moves)         until they are all done, shared among the tractors · isTowOver(deck, side, now)
//   liftFor(deck, side, use)   the place on an elevator it goes below from, or null: none is free now. Its own when it stands on one
//   hasLift(deck, side)        whether it could ever go below as the others stand: on one it may stand on already it waits for the one beside it · isKept(deck, no, setFor)   a spot on it is kept for players: it carries nobody, down or up
//   liftReached(deck, side, use)   { sides } the elevator it gets to once those on it are gone, or null: it is shut in
//   liftToRaise(deck, use)               { lift, place } with nothing on it, or null
//   startDue(deck, use, now)        { side, to, way } the next tow that may begin, or null. Those HANDLER ordered go first and wait for no pause between two. Looking for a way takes some milliseconds: one jet is asked a second
//                                   One that stands where nobody parks (its tow was broken off) goes first, before those HANDLER ordered: the others cannot pass. Its tractor is with it, so it needs none of the four
//   rerouteDue(deck, use, now)      { side, way } a tow under way that somebody now stands in the way of, and its way round him from where it is; null: none, or there is no way yet: it waits (rolling.js holds it)
//   blockersOf(deck, side, use)     null, or its tow was looked for with nobody moving and there is no way: the names of those without whom there would be one, found one by one with each call
//                                   One that waits on an elevator to go below: who stays beside it
//   use { isLandingAreaReady, isLandingAreaClosed, launching: [catapult numbers] }
//   isOnLift(deck, p) · isGoingDown(deck, p, side)   it is on an elevator another one goes below with · stopAt(deck, side, now)   where a tow that is stopped leaves the jet
//   onLift(deck, no)                { sides, isPlayer, isAwaited }
// Numbers are ours.

const G = require('./geometry.js');
const R = require('./room.js');
const W = require('./way.js');
const { typeOf } = require('./types.js');
const { isTouching } = require('./way-room.js');

const TRACTORS = 4;
const BETWEEN_MS = 12_000;    // between two of a respot
const DOWN_MS = 20_000;       // measured in DCS, from the order until it stands
const UP_MS = 27_000;
const ON_LIFT_M = 12;
const STEP_M = 4;
const THOROUGH_S = 10;        // so often a deck on which nothing moves is searched for a way
const BESIDE_S = 5;           // and one on which something moves
const OTHER_PLACES = 6;
const ASKED = 4;
const LOOK_M = 2;             // so often along its way a tow is looked at
const ABOUT = Object.freeze({ longer: 1.1, moreM: 15, together: 3 }); // of a tow not planned yet; so many are under way at once, as a rule
const MINUTE_MS = 60_000;
const OFF = Object.freeze({ f: Infinity, r: Infinity }); // below

const placeOf = (deck, name) => G.placeAt(deck.plan, name);
/** How far a tow has come: DCS says it, else the time. */
const alongOf = (deck, side, now) => deck.towed[side]?.alongM ?? W.alongAfter(W.wayOf(deck.jets[side]), now - deck.jets[side].since);
/** Where one that is towed is now, and how much of its way is behind it, 0 to 1. */
function underWay(deck, side, now) {
  const way = W.wayOf(deck.jets[side]), m = alongOf(deck, side, now), long = W.lengthOf(way);
  return { ...W.along(way, m), done: long > 0 ? Math.min(1, m / long) : 1 };
}
const isTowOver = (deck, side, now) => deck.towed[side]?.isThere ?? now >= deck.jets[side].since + W.towedMs(W.wayOf(deck.jets[side]));

const middleOf = (deck, no) => { const [a, b] = deck.plan.elevators[no].places.map(n => placeOf(deck, n)); return { f: (a.f + b.f) / 2, r: (a.r + b.r) / 2 }; };
/** Whether that point is on an elevator. */
const isOnLift = (deck, p) => Object.keys(deck.plan.elevators).some(no => G.gap(p, middleOf(deck, no)) < ON_LIFT_M);

/** Whether somebody waits there to go below, or is on the way there for it: one put beside him would keep the elevator up for ever. */
function isGoingDown(deck, p, side) {
  const lift = Object.keys(deck.plan.elevators).find(no => G.gap(p, middleOf(deck, no)) < ON_LIFT_M);
  return lift !== undefined && Object.entries(deck.jets).some(([s, j]) => s !== side && j.isBelow && [j.at, j.to].some(q => q !== null && G.gap(q, middleOf(deck, lift)) < ON_LIFT_M));
}

const isKept = (deck, no, setFor = deck.setFor) => deck.plan.elevators[no].places.some(n => deck.plan.keep[setFor].includes(Number(n)));

function hasLift(deck, side) {
  const isStaying = ([s, j]) => s !== side && R.isCold(j) && !j.isBelow && j.state !== 'RIDING', isNear = (p, no) => G.gap(p, middleOf(deck, no)) < ON_LIFT_M;
  return Object.keys(deck.plan.elevators).some(no => !isKept(deck, no) && !deck.units.some(u => isNear(u, no)) && (isNear(deck.jets[side].at, no) || !Object.entries(deck.jets).filter(isStaying).some(([, j]) => isNear(R.goalOf(j), no))));
}

/** The elevators that can be cleared for those that go below: no player on it, nobody HANDLER put there, not in the landing area; the one with the fewest on it first. */
function liftsToClear(deck, setFor) {
  const on = (no) => Object.keys(deck.jets).filter(s => deck.jets[s].state === 'STANDING' && G.gap(deck.jets[s].at, middleOf(deck, no)) < ON_LIFT_M);
  const isFit = (no) => !isKept(deck, no, setFor) && !deck.plan.elevators[no].isInLandingArea && !deck.units.some(u => G.gap(u, middleOf(deck, no)) < ON_LIFT_M) && on(no).every(s => !deck.jets[s].isByHand);
  return Object.keys(deck.plan.elevators).filter(isFit).sort((a, b) => on(a).length - on(b).length || b - a).map(no => ({ places: deck.plan.elevators[no].places, sides: on(no) }));
}

function respotMoves(deck, setFor, isAuto = false) {
  const moves = movesFor(deck, setFor, isAuto), below = moves.filter(m => m.to === null).map(m => m.side);
  if (!below.length) return moves;
  const jets = { ...deck.jets };
  for (const { side, to } of moves) jets[side] = { ...jets[side], state: 'STANDING', to, isBelow: to === null };
  const clear = below.some(side => !hasLift({ ...deck, setFor, jets }, side)) ? liftsToClear(deck, setFor)[0] : null;
  return clear ? movesFor(deck, setFor, isAuto, clear) : moves;
}

function movesFor(deck, setFor, isAuto, clear = { places: [], sides: [] }) {
  const next = { ...deck, setFor }, all = R.placesFor(next).filter(p => clear.places.every(n => G.gap(placeOf(deck, n), p) >= R.APART_M)), moved = new Map(clear.sides.filter(s => !deck.jets[s].isBelow).map(s => [s, OFF]));
  const isWrong = ([, jet]) => ['STANDING', 'TOWED'].includes(jet.state) && !jet.isBelow && !(isAuto && jet.isByHand && setFor === deck.setFor) && !R.isFit(next, R.goalOf(jet));
  const first = setFor === 'LAUNCH' ? (a, b) => a.f - b.f : (a, b) => b.f - a.f; // the farthest from the way of the others
  const wrong = Object.entries(deck.jets).filter(isWrong).sort(([, a], [, b]) => (b.mark === 'DOWN') - (a.mark === 'DOWN') || first(R.goalOf(a), R.goalOf(b)));
  const isFree = (side, p) => !isGoingDown(deck, p, side) && R.standing(deck, side).every(q => G.gap(moved.get(q.side) ?? q, p) >= R.APART_M)
    && R.touchedAt(deck, p, deck.jets[side].type, side).every(q => moved.has(q.side) || deck.jets[q.side].queue !== null);
  for (const [side, jet] of wrong) {
    if (moved.has(side)) continue;
    const places = jet.type === 'E2' ? [...all].reverse() : all; // the wide Hawkeye where there is most room: last
    moved.set(side, jet.mark === 'DOWN' ? OFF : places.find(p => isFree(side, p)) ?? OFF);
  }
  return [...moved].map(([side, to]) => ({ side, to: to === OFF ? null : to }));
}

function minutesFor(deck, moves) {
  const busy = Array(ABOUT.together).fill(0);
  for (const { side, to } of moves) {
    const jet = deck.jets[side], goal = to ?? placeOf(deck, deck.plan.elevators[1].places[0]);
    busy.sort((a, b) => a - b);
    busy[0] += W.towedMs([[jet.at, goal]]) * ABOUT.longer / MINUTE_MS + ABOUT.moreM / W.FAST_MS / 60;
  }
  return Math.max(...busy);
}

function onLift(deck, no) {
  const isNear = (p) => p !== null && G.gap(p, middleOf(deck, no)) < ON_LIFT_M, all = Object.entries(deck.jets);
  return { sides: all.filter(([, j]) => j.state === 'STANDING' && isNear(j.at)).map(([side]) => side), isPlayer: deck.units.some(isNear), isAwaited: all.some(([, j]) => j.state === 'TOWED' && isNear(j.to)) };
}

/** Elevators that may go now. */
function liftsOf(deck, use) {
  const isShut = (no) => deck.plan.elevators[no].isInLandingArea === true && !use.isLandingAreaClosed;
  return Object.keys(deck.plan.elevators).filter(no => deck.lifts[no].state === 'AT_DECK' && !isShut(no) && !isKept(deck, no)).sort((a, b) => a - b);
}

/** Whether elevator `no` is free to go: { by: [{ side } or { unit }] on it or on their way to it, isShut: aircraft land over it, isKept: a spot on it is kept for players }. */
function liftUse(deck, use, no) {
  const isNear = (p) => p !== null && G.gap(p, middleOf(deck, no)) < ON_LIFT_M;
  const cold = Object.entries(deck.jets).filter(([, j]) => R.isCold(j) && j.state !== 'RIDING' && ((j.state === 'STANDING' && isNear(j.at)) || isNear(j.to))).map(([side]) => ({ side }));
  const { isInLandingArea = false } = deck.plan.elevators[no];
  return { by: [...cold, ...deck.units.filter(isNear)], isShut: isInLandingArea && !use.isLandingAreaClosed, isKept: isKept(deck, no) };
}

/** Where a tow that is broken off leaves it: where it has got to, or the next point of its way with room; its end is its own. */
function stopAt(deck, side, now) {
  const jet = deck.jets[side], way = W.wayOf(jet), long = W.lengthOf(way);
  for (let m = alongOf(deck, side, now); m < long; m += STEP_M) {
    const { f, r, h } = W.along(way, m);
    if (R.isRoom(deck, { f, r }, side) && !R.standingAt(deck, { f, r, h }, side).length) return { f, r, h };
  }
  return jet.to;
}

function liftFor(deck, side, use) {
  const { at } = deck.jets[side], isGoalOfOther = (no) => Object.entries(deck.jets).some(([s, j]) => s !== side && !j.isBelow && j.to !== null && G.gap(j.to, middleOf(deck, no)) < ON_LIFT_M);
  for (const no of liftsOf(deck, use).sort((a, b) => (G.gap(at, middleOf(deck, b)) < ON_LIFT_M) - (G.gap(at, middleOf(deck, a)) < ON_LIFT_M))) {
    const { sides, isPlayer } = onLift(deck, no), others = sides.filter(s => s !== side);
    if (isPlayer || others.some(s => !deck.jets[s].isBelow) || isGoalOfOther(no)) continue;
    if (sides.includes(side) && deck.plan.elevators[no].places.includes(G.nameAt(deck.plan, at))) return at;
    const free = deck.plan.elevators[no].places.map(n => placeOf(deck, n)).find(p => R.isRoom(deck, p, side));
    if (free) return free;
  }
  return null;
}

function liftToRaise(deck, use) {
  for (const no of liftsOf(deck, use)) {
    const { sides, isPlayer, isAwaited } = onLift(deck, no);
    const place = deck.plan.elevators[no].places[0];
    if (!sides.length && !isPlayer && !isAwaited && R.isRoom(deck, placeOf(deck, place))) return { lift: no, at: placeOf(deck, place) };
  }
  return null;
}

/** What no way may cross: what is in use, and an elevator that is not up. */
function shutFor(deck, use) {
  const away = Object.keys(deck.lifts).filter(no => deck.lifts[no].state !== 'AT_DECK').map(no => middleOf(deck, no));
  return (p) => (use.isLandingAreaReady && G.isInLandingArea(deck.plan, p)) || use.launching.some(no => G.isOnCatapult(deck.plan, p, no)) || away.some(m => G.gap(m, p) < ON_LIFT_M);
}

/** All a tow keeps clear of: what stands there or will, and those under way. */
function othersOf(deck, side, now) {
  const all = Object.entries(deck.jets).filter(([s, j]) => s !== side && R.isCold(j));
  return {
    others: [...all.map(([s, j]) => ({ ...(j.state === 'TOWED' ? j.to : j.at), type: j.type, side: s, isLoose: R.isLoose(deck.plan, j) })),
      ...all.filter(([s, j]) => j.state === 'TOWED' && deck.towed[s]?.isHeld).map(([s, j]) => ({ ...underWay(deck, s, now), type: j.type, side: s })), // it waits there, nobody knows how long
      ...deck.units.map(({ unit, f, r, h, type }) => ({ f, r, h: h ?? 0, type: typeOf(type), unit }))],
    towed: all.filter(([s, j]) => j.state === 'TOWED' && !deck.towed[s]?.isHeld).map(([s, j]) => ({ legs: W.wayOf(j), alongM: alongOf(deck, s, now) })),
  };
}

const inVain = new Map(); // decks without a way, as text -> { by, left } who is in the way, and who is still to be asked: nothing is looked for twice while nothing has changed
const keyOf = (q, shut) => JSON.stringify([q.from, q.to, q.type, q.isQuick, q.others, q.towed.length, shut]);

/** The nearest ones, any of which may be in the way. */
function nearestIn(q) {
  const nearest = (p) => [...q.others].sort((a, b) => G.gap(a, p) - G.gap(b, p)).slice(0, ASKED);
  return [...new Set([...nearest(q.from), ...nearest(q.to)])];
}

/** W.findWay, or null at once when it found none for just this. */
function findOnce(q, shut) {
  const key = keyOf(q, shut);
  if (inVain.has(key)) return null;
  const way = W.findWay(q);
  if (inVain.size > 200) inVain.clear();
  if (!way && !q.towed.length) inVain.set(key, { by: [], left: nearestIn(q) });
  return way;
}

const reached = new Map(); // questions of liftReached, as text -> whether there is a way: it is asked again for each jet on the elevator
function liftReached(deck, side, use) {
  const { at } = deck.jets[side], goalOf = ({ places }) => placeOf(deck, places[0]);
  for (const lift of liftsToClear(deck, deck.setFor).sort((a, b) => a.sides.length - b.sides.length || G.gap(at, goalOf(a)) - G.gap(at, goalOf(b)))) {
    const sides = lift.sides.filter(s => s !== side), jets = Object.fromEntries(Object.entries(deck.jets).filter(([s]) => !sides.includes(s)));
    if (sides.length < lift.sides.length) return { sides }; // it stands on it
    const { q, shut } = questionFor({ ...deck, jets }, side, use, 0);
    const ask = { ...q, to: goalOf(lift), isQuick: true }, key = keyOf(ask, shut);
    if (reached.size > 200) reached.clear();
    if (!reached.has(key)) reached.set(key, findOnce(ask, shut) !== null);
    if (reached.get(key)) return { sides };
  }
  return null;
}

/** Other places for one that finds no way to its own. */
const otherPlaces = (deck, side) => R.placesFor(deck).filter(p => G.gap(p, deck.jets[side].at) > 1 && R.isRoom(deck, p, side) && !R.standingAt(deck, p, side).length && !isGoingDown(deck, p, side)).slice(0, OTHER_PLACES);

/** Jets of a respot take each other's places: the deepest is filled first, or the first ones there would shut the bow for the rest. */
const isExchangeable = (j) => j.state === 'STANDING' && j.queue !== null && j.to !== null && !j.isBelow && !j.isByHand && j.type !== 'E2';
function goalsFor(deck, side) {
  const jet = deck.jets[side];
  if (!isExchangeable(jet)) return [jet.to];
  const all = R.placesFor(deck), depth = (p) => { const i = all.findIndex(q => G.gap(p, q) < 1); return i < 0 ? all.length : i; };
  const free = Object.values(deck.jets).filter(isExchangeable).map(j => j.to).filter(p => !R.standingAt(deck, p, side).length);
  return free.length ? free.sort((a, b) => depth(a) - depth(b)) : [jet.to];
}

function questionFor(deck, side, use, now) {
  const { at, type } = deck.jets[side];
  return { q: { plan: deck.plan, from: at, type, ...othersOf(deck, side, now), isShut: shutFor(deck, use) }, shut: [use, Object.keys(deck.lifts).filter(no => deck.lifts[no].state !== 'AT_DECK')] };
}

/** One that waits on an elevator to go below: those beside it that stay. Null: none. */
function besideOnLift(deck, side, at) {
  const no = Object.keys(deck.plan.elevators).find(n => !isKept(deck, n) && G.gap(at, middleOf(deck, n)) < ON_LIFT_M);
  const by = no === undefined ? [] : onLift(deck, no).sides.filter(s => s !== side && !deck.jets[s].isBelow).map(s => ({ side: s, unit: undefined }));
  return by.length ? by : null;
}

function blockersOf(deck, side, use) {
  const { to, queue, isBelow, at } = deck.jets[side];
  if (isBelow && queue !== null) return besideOnLift(deck, side, at);
  if (queue === null || to === null || Object.values(deck.jets).some(j => j.state === 'TOWED')) return null;
  const there = R.standingAt(deck, to, side);
  if (there.length) return there.map(({ side: other, unit }) => ({ side: other, unit }));
  const { q, shut } = questionFor(deck, side, use, 0);
  const found = inVain.get(keyOf({ ...q, to, isQuick: false }, shut));
  if (!found) return null;
  const next = found.left.shift(); // would the plain curves find a way without it? That may take a tenth of a second or two: one each time
  if (next && W.findWay({ ...q, to, isQuick: true, others: q.others.filter(o => o.side !== next.side || o.unit !== next.unit) })) found.by.push({ side: next.side, unit: next.unit });
  return found.by;
}

/** The ends of its way it may be parked at beside that one. */
const endsBeside = (jet, { isLoose }) => (isLoose ? [jet.at] : [jet.at, jet.to]);
/** Who stands on what is left of its way: the side of a cold jet, or null. Pilots' aircraft move by themselves: rolling.js waits for them. */
function standsInWay(deck, side, now) {
  const jet = deck.jets[side], way = W.wayOf(jet), long = W.lengthOf(way), from = alongOf(deck, side, now);
  const cold = Object.entries(deck.jets).filter(([s, j]) => s !== side && j.state === 'STANDING').map(([s, j]) => ({ ...j.at, type: j.type, side: s, isLoose: R.isLoose(deck.plan, j) }));
  for (let m = from; m < long; m += LOOK_M) {
    const p = { ...W.along(way, m), type: jet.type }, other = cold.find(o => isTouching(p, o, endsBeside(jet, o)));
    if (other) return other.side;
  }
  return null;
}

function rerouteDue(deck, use, now) {
  const all = Object.keys(deck.jets).filter(s => deck.jets[s].state === 'TOWED' && !isTowOver(deck, s, now) && (standsInWay(deck, s, now) !== null || deck.towed[s]?.isBlocked));
  if (!all.length) return null;
  const side = all[Math.floor(now / 1000) % all.length], { f, r, h } = underWay(deck, side, now), { to } = deck.jets[side]; // one a second: looking for a way takes time
  const at = { ...deck, jets: { ...deck.jets, [side]: { ...deck.jets[side], at: { f, r, h } } } }, { q, shut } = questionFor(at, side, use, now);
  const way = findOnce({ ...q, to, isQuick: true }, shut);
  return way ? { side, way } : null;
}

/** It stands where nobody is parked and waits to get away: its tow was broken off. */
const isStranded = (deck, side) => deck.jets[side].queue !== null && R.isLoose(deck.plan, deck.jets[side]);

function startDue(deck, use, now) {
  const towed = Object.values(deck.jets).filter(j => j.state === 'TOWED'), stranded = Object.keys(deck.jets).filter(s => isStranded(deck, s));
  if (towed.length >= TRACTORS + stranded.length) return null;
  const all = Object.keys(deck.jets).filter(s => deck.jets[s].queue !== null).sort((a, b) => deck.jets[a].queue - deck.jets[b].queue);
  const ordered = stranded.length ? stranded : all.filter(s => deck.jets[s].isByHand), isOrdered = ordered.length > 0 && Math.floor(now / 1000) % BESIDE_S !== 0, waiting = isOrdered ? ordered : all; // a second in five for the rest
  if (!waiting.length || (!isOrdered && towed.some(j => now - j.since < BETWEEN_MS))) return null;
  const second = Math.floor(now / 1000), side = waiting[second % waiting.length], jet = deck.jets[side], goals = jet.isBelow ? [liftFor(deck, side, use)] : goalsFor(deck, side), [to] = goals;
  if (!to) return null;
  if (G.gap(jet.at, to) < 1) return { side, to, way: [[jet.at, to]] };
  if (!isOrdered && towed.length && second % BESIDE_S >= waiting.length) return null;
  const { q, shut } = questionFor(deck, side, use, now);
  const isStill = !towed.length && second % THOROUGH_S < waiting.length; // nobody it could wait for
  const way = R.standingAt(deck, to, side).length ? null : findOnce({ ...q, to, isQuick: !isStill }, shut);
  if (way) return { side, to, way };
  for (const other of isStill && !jet.isBelow && !jet.isByHand ? [...goals.slice(1), ...otherPlaces(deck, side)] : []) {
    const round = findOnce({ ...q, to: other, isQuick: true }, shut);
    if (round) return { side, to: other, way: round };
  }
  return null;
}

module.exports = { underWay, liftUse, DOWN_MS, UP_MS, respotMoves, minutesFor, isTowOver, onLift, isOnLift, isGoingDown, stopAt, standsInWay, endsBeside, rerouteDue, liftFor, hasLift, liftReached, isKept, liftToRaise, startDue, blockersOf, placeOf };
