'use strict';

// Where cold jets are parked: looked for on the deck as it is now, there is no list of places (docs/adr/0235). Pure, and slow (some tenths of a second when many
// move): it is asked beside the server's work (thoughts.js).
//   layoutFor(deck, setFor, { isAnew })   [{ side, to }] those that move, in the order they are towed; `to` null: below. `isAnew`: none of them stands anywhere yet
//     A jet that stands where it may stay is not moved. Of the rest one goes first and deepest, the next beside it or before it: for a launch the one needed last, else the
//     one that gets out first. It is a plan: which place each gets is settled when its tow begins,
//   placeNow(deck, side, find, { tries, ways })   { to, way } the best place there is a way to now: `find(place, n)` looks for one, `n` places were tried before; `ways` those pilots taxi, waysNow(deck, side) when not given
//   nextPlaces(deck, type, count, except)   the best places now for one more of that type
//   isParking(deck, setFor, p, type)   · isInWay(deck, jet)   it has to leave where it stands, as the deck is set · mayStay(deck, setFor, jet)
//     A broken one goes below, and a helicopter: the one that flies has a spot of its own (docs/adr/0230)
//     None is chosen on a pilot's way to the catapults, or that from a spot kept for players (way-out.js)
//   liftsToWork(deck, setFor)   those in use now, two while many are to come up · liftToWork(deck, setFor)   the first elevator jets go below and come up by, or null: on each stands somebody who stays, or a spot on it is kept for players
// The plan says how jets are packed (`packs`): in drawn rows, or on which headings and from where on: the end of the deck, or its edge.

const G = require('./geometry.js');
const R = require('./room.js');
const { TYPES } = require('./types.js');
const { isNearer } = require('./outline.js');
const { findWay } = require('./way.js');
const { circlesOf, hullOf } = require('./way-room.js');
const { roomToPark, clearOf, BESIDE_M } = require('./keep-clear.js');
const { isOver, isOverAny } = require('./opening.js');
const { pilotWays, isOnWay } = require('./way-out.js');
const { rowsOf, isInRow, keptForOthers } = require('./rows.js');

const STEP_M = 1;
const FULL = 25;        // aircraft and spots kept: beyond that a deck works worse (ADR 0232)
const MANY = 4;         // jets to come up: from so many on two elevators work
const MOST = 400;       // places of jets remembered
const TRIES = 25, NEAR_M = 4; // so many places are tried before a jet waits; none near one there was no way to
const ON_LIFT_M = 9, FAR_M = 24, SHUT_IN_M = 22;
const asPlace = ([f, r, h]) => ({ f, r, h });
const LEAVES = Object.freeze({ H60: 0, E2: 1, S3: 2, F14: 3, FA18: 4 }); // who is needed last goes deepest: nobody flies the first three
const leavesAt = (jet) => LEAVES[jet.type] + (jet.mark === 'SPARE' ? 10 : 0);

const isMovable = (jet) => ['STANDING', 'TOWED'].includes(jet.state) && !jet.isBelow;

function freeLifts(deck, setFor) {
  const { elevators, keep, liftFirst } = deck.plan, isDrawnFor = (no) => rowsOf(deck.plan, setFor).length > 0 && liftFirst[setFor] === no; // the rows leave that one free: whoever stands on it for a while leaves again
  const isFree = (no) => {
    const { places, isInLandingArea } = elevators[no], near = (p) => p !== null && places.some(n => G.gap(G.placeAt(deck.plan, n), p) < ON_LIFT_M);
    return !isInLandingArea && !places.some(n => keep[setFor].includes(Number(n))) && (isDrawnFor(no) || !deck.units.some(near)) && !Object.values(deck.jets).some(j => j.isByHand && !j.isBelow && R.goalOf(j) && (near(R.goalOf(j)) || isOver(deck, no, { ...R.goalOf(j), type: j.type })));
  };
  const first = (no) => (liftFirst[setFor] === no ? 0 : 1);
  return Object.keys(elevators).filter(isFree).sort((a, b) => first(a) - first(b));
}
const liftToWork = (deck, setFor) => freeLifts(deck, setFor)[0] ?? null;
const isFlying = (j) => j.state === 'HANGAR' && !j.isBelow && j.mark === null && !j.isByHand && TYPES[j.type].isFlown;
/** With many to come up for a launch a second one works too, and is cleared for that: not for the last ones, which are parked there. Where rows are drawn there are some on it. */
function liftsToWork(deck, setFor) {
  const all = freeLifts(deck, setFor), here = deck.plan.keep[setFor].length + R.standing(deck).length, more = Object.values(deck.jets).filter(isFlying).length;
  return all.slice(0, setFor === 'LAUNCH' && !rowsOf(deck.plan, setFor).length && Math.min(more, FULL - here) >= MANY ? 2 : 1);
}

const NOT_ITS = 1000; // a place drawn for another type
const known = new WeakMap(); // plan -> question -> { may, isClear, places: type -> where one may stand, the best first }
function groundFor(deck, setFor, lifts = liftsToWork(deck, setFor)) {
  const { plan, landers = 0 } = deck, hasTeams = Boolean(deck.teams), key = `${setFor} ${landers} ${lifts} ${hasTeams}`;
  if (!known.has(plan)) known.set(plan, new Map());
  const all = known.get(plan);
  if (!all.has(key)) {
    const q = { plan, setFor, landers, lifts, hasTeams }, isClear = clearOf(q);
    all.set(key, { may: roomToPark(q, isClear), isClear, places: new Map() });
  }
  return all.get(key);
}

function candidates(deck, setFor, type) {
  const { may, places } = groundFor(deck, setFor), { hull, packs } = deck.plan;
  if (places.has(type)) return places.get(type);
  const out = [], fs = hull.map(([f]) => f), rs = hull.map(([, r]) => r);
  rowsOf(deck.plan, setFor).forEach(({ type: its, f, r, h }, i) => { const p = { f, r, h }; if (may(p, type)) out.push({ p, cost: i + (its === type ? 0 : NOT_ITS) }); }); // each type in its own places, then in any it fits
  for (const { h, from, plus = 0, within } of packs[setFor].filter(pack => pack.from)) {
    for (let f = Math.min(...fs); f <= Math.max(...fs); f += STEP_M) {
      for (let r = Math.min(...rs); r <= Math.max(...rs); r += STEP_M) {
        const p = { f, r, h };
        if (G.isInside(within, p) && may(p, type)) out.push({ p, cost: plus + f * from[0] + r * from[1] });
      }
    }
  }
  places.set(type, out.sort((a, b) => a.cost - b.cost).map(({ p }) => p));
  return places.get(type);
}

/** Whether one may be parked there: on one of the parts of the deck jets are packed on, and clear of all that is used. */
const isParking = (deck, setFor, p, type, lifts) => isPacked(deck, setFor, p) && isInRow(deck.plan, setFor, p) && groundFor(deck, setFor, lifts).may(p, type);
const isPacked = ({ plan }, setFor, p) => plan.packs[setFor].some(({ within }) => G.isInside(within, p));
/** Where it stands now it keeps nothing from its use. One an older layout put nearer to the edge than any is parked now is in nobody's way. */
const isBeside = (deck, { at, type }) => isPacked(deck, deck.setFor, at) && groundFor(deck, deck.setFor, []).isClear(at, type);
/** It stands over an elevator that is not up: that one cannot come back. */
const isOverAway = (deck, { type, ...jet }) => isOverAny(deck, { ...R.goalOf(jet), type });
const mayStay = (deck, setFor, jet) => jet.isByHand || (!isOverAway(deck, jet) && isParking(deck, setFor, R.goalOf(jet), jet.type));
/** On an elevator that is to bring up more. */
const isOnBusyLift = (deck, { at, type }) => { const lifts = liftsToWork(deck, deck.setFor); return lifts.length > 1 && lifts.some(no => isOver(deck, no, { ...at, type })); };
/** The ground before the elevator does not count: which one works changes with everybody who taxis over it, and nobody is moved for that. */
const isInWay = (deck, jet) => R.isIdle(jet) && (isOverAway(deck, jet) || ((!isBeside(deck, jet) || isOnBusyLift(deck, jet)) && (!jet.isLanded || G.isInLandingArea(deck.plan, jet.at))));

/** Whether a jet at p is clear of all those. */
function isApart(p, type, others) {
  const near = others.filter(o => G.gap(o, p) < FAR_M);
  if (!near.length) return true;
  const mine = circlesOf(p), half = TYPES[type].halfWidthM;
  return near.every(o => (o.unit === undefined ? G.gap(o, p) >= R.APART_M && !isNearer({ ...p, type }, o, BESIDE_M) : o.hull.every(b => mine.every(a => G.gap(a, b) >= half + b.reach + BESIDE_M))));
}
const withHull = (o) => ({ ...o, hull: hullOf(o) });
const unitsOf = (deck) => deck.units.map(u => withHull({ f: u.f, r: u.r, h: u.h ?? 0, type: u.type, unit: u.unit }));

/** The best place for one more, and what `find(place, how many were tried)` has for it: null there is no way, false nobody gets there now, which is no try, undefined there is no time to look on. */
const beside = new WeakMap(); // candidates -> one that stands there, as text -> for each candidate: not looked at, apart or not
/** i => whether that candidate is clear of all of them: what two places are to each other is looked at once. */
function apartFrom(places, type, others) {
  if (!beside.has(places)) beside.set(places, new Map());
  const all = beside.get(places), known = others.map((o) => {
    const key = JSON.stringify([o.f, o.r, o.h, o.type, o.unit]);
    if (!all.has(key)) { if (all.size >= MOST) all.delete(all.keys().next().value); all.set(key, new Uint8Array(places.length)); }
    return all.get(key);
  });
  return (i) => others.every((o, n) => { known[n][i] ||= isApart(places[i], type, [o]) ? 1 : 2; return known[n][i] === 1; });
}

function placeFor(deck, setFor, type, { taken, ways }, find, tries = TRIES) {
  const tried = [], places = candidates(deck, setFor, type), isKept = keptForOthers(deck, setFor, type), isFree = apartFrom(places, type, taken);
  for (const [i, p] of places.entries()) {
    if (tried.some(q => q.h === p.h && G.gap(q, p) < NEAR_M) || !isFree(i) || isKept(p) || isOnWay(ways, p, type)) continue;
    const way = find(p, tried.length);
    if (way) return { to: p, way };
    if (way === false) continue;
    if (way === undefined) return null;
    tried.push(p);
    if (tried.length >= tries) return null;
  }
  return null;
}
const waysNow = (deck, side = null) => pilotWays(deck, deck.setFor, staying(deck, side));
const placeNow = (deck, side, find, { tries, ways = waysNow(deck, side) } = {}) => placeFor(deck, deck.setFor, deck.jets[side].type, { ways, taken: [...Object.entries(deck.jets).filter(([s, j]) => s !== side && R.isCold(j) && !j.isBelow)
  .map(([, j]) => withHull({ ...(j.state === 'TOWED' || (j.isByHand && j.to) ? j.to : j.at), type: j.type })), ...unitsOf(deck)] }, find, tries);
/** The others that stand where they stay, or are towed there. */
const staying = ({ jets }, except) => Object.entries(jets).filter(([s, j]) => s !== except && R.isCold(j) && !j.isBelow && (j.queue === null || (j.isByHand && j.to))).map(([, j]) => ({ ...R.goalOf(j), type: j.type, isByHand: j.isByHand }));

/** Of those that stay the ones that go too, for they shut in one that has to leave: the nearest first, until it gets out. */
function shuttingIn(deck, setFor, goes, stays) {
  const { plan, jets } = deck, also = new Set(), as = (s) => ({ ...R.goalOf(jets[s]), type: jets[s].type, side: s });
  for (const side of goes) {
    const at = R.goalOf(jets[side]), isOut = () => findWay({ plan, from: at, to: asPlace(plan.open), type: jets[side].type, others: stays.filter(s => !also.has(s)).map(as), isShut: () => false }) !== null;
    const near = stays.filter(s => !also.has(s) && !jets[s].isByHand && G.gap(R.goalOf(jets[s]), at) < SHUT_IN_M).sort((a, b) => G.gap(R.goalOf(jets[a]), at) - G.gap(R.goalOf(jets[b]), at));
    if (!near.length || isOut()) continue;
    for (const s of near) { also.add(s); if (isOut()) break; also.delete(s); }
  }
  return also;
}

function layoutFor(deck, setFor, { isAnew = false } = {}) {
  const { plan, jets } = deck, all = Object.keys(jets).filter(s => isMovable(jets[s])), ground = all.filter(s => !isAnew && mayStay(deck, setFor, jets[s]));
  const ways = pilotWays(deck, setFor, ground.map(s => ({ ...R.goalOf(jets[s]), type: jets[s].type, isByHand: jets[s].isByHand }))), may = ground.filter(s => jets[s].isByHand || !isOnWay(ways, R.goalOf(jets[s]), jets[s].type));
  const also = shuttingIn(deck, setFor, isAnew ? [] : all.filter(s => !may.includes(s)), may), stays = may.filter(s => !also.has(s));
  const outFirst = (a, b) => (isAnew ? 0 : (setFor === 'LAUNCH' ? 1 : -1) * (R.goalOf(jets[a]).f - R.goalOf(jets[b]).f)); // the ones nobody stands before
  const needed = (a, b) => (setFor === 'LAUNCH' ? leavesAt(jets[a]) - leavesAt(jets[b]) : 0);
  const goes = all.filter(s => !stays.includes(s)).sort((a, b) => needed(a, b) || outFirst(a, b) || Number(a) - Number(b));
  const as = (side, p) => withHull({ ...p, type: jets[side].type, side });
  const placed = [...stays.map(s => as(s, R.goalOf(jets[s]))), ...unitsOf(deck)], moves = [];
  for (const side of goes) {
    const { type, mark } = jets[side], isFull = placed.length + plan.keep[setFor].length >= FULL;
    const to = mark === 'DOWN' || isFull || TYPES[type].category === 'Helicopters' ? null : placeFor(deck, setFor, type, { taken: placed, ways }, () => true)?.to ?? null;
    if (to) placed.push(as(side, to));
    moves.push({ side, to });
  }
  return [...moves.filter(m => m.to === null), ...moves.filter(m => m.to !== null)];
}

function nextPlaces(deck, type, count, except = null) {
  const taken = [...Object.entries(deck.jets).filter(([side, j]) => side !== except && R.goalOf(j)).map(([, j]) => withHull({ ...R.goalOf(j), type: j.type })), ...unitsOf(deck)], ways = pilotWays(deck, deck.setFor, staying(deck, except)), isKept = keptForOthers(deck, deck.setFor, type), out = [];
  for (const p of candidates(deck, deck.setFor, type)) {
    if (out.length >= count) break;
    if (!isKept(p) && out.every(q => G.gap(q, p) >= ON_LIFT_M) && isApart(p, type, taken) && !isOnWay(ways, p, type)) out.push(p);
  }
  return out;
}

module.exports = { layoutFor, placeNow, waysNow, nextPlaces, isInWay, isOverAway, mayStay, liftToWork, candidates, FULL };
