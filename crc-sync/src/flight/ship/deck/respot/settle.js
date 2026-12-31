'use strict';

// The planner of a respot (docs/adr/0239): which jet goes where, and in which order they are towed; settled once, when the deck is set for something else. Pure, and slow (some ten seconds):
// asked beside the server's work. Which tug takes which is not settled here: that is seen when one is free (tows.js).
//   settle(deck, setFor, { isAnew, untilMs })   [{ side, to }] those that move, the first one first; `to` null: below. `isAnew`: none of them stands anywhere yet · `isWhole`: also when only a few have to. One that stands aside for a while is there twice
//     When only a few stand where they may not, those alone move: whoever has a place keeps it
//   goesNow(deck, setFor)                       [side] those that may not stay where they stand or go to
//   placeForOne(deck, type, except, more)       one place more as the deck is now, or null; `more` others come as well
// The order is that of a whole respot carried out in the head (run.js), the quickest of a few.

const G = require('../geometry.js'), { endOf, groundNow, isMovable } = require('./ends.js'), { run, order } = require('./run.js'), { goalOf } = require('../room.js'), L = require('../lifts.js');

const FEW = 4, PASSES = 2, MORE = 4, TUGS = 6, STAYS_M = 1.5, STAYS_DEG = 8, WAITING_S = 5000;
const turned = (a, b) => Math.abs((((a - b + 540) % 360) + 360) % 360 - 180);
const isAt = (a, b) => G.gap(a, b) < STAYS_M && turned(a.h, b.h) < STAYS_DEG;
const place = ({ f, r, h }) => ({ f, r, h: ((h % 360) + 360) % 360 });

function goesNow(deck, setFor) {
  const may = groundNow(deck, setFor);
  return Object.keys(deck.jets).filter(s => isMovable(deck.jets[s]) && may({ type: deck.jets[s].type, ...goalOf(deck.jets[s]) }) === null);
}

/** The places left for those that move, each the nearest one of its type; null: below. */
function sharedOut(deck, sides, places) {
  const free = [...places], [f, r] = deck.plan.open;
  return [...sides].sort((a, b) => G.gap(goalOf(deck.jets[a]), { f, r }) - G.gap(goalOf(deck.jets[b]), { f, r })).map((side) => { // whoever is nearest to the open deck gets away first
    const [p] = free.filter(q => q.type === deck.jets[side].type).sort((a, b) => G.gap(goalOf(deck.jets[side]), a) - G.gap(goalOf(deck.jets[side]), b));
    if (p) free.splice(free.indexOf(p), 1);
    return { side, to: p ? place(p) : null };
  });
}

/** The order of all, by a respot in the head: { side, to } as they are called. */
function ordered(deck, setFor, sides, places) {
  const { plan, jets, teams } = deck, [f, r, h] = plan.out[setFor], goals = order(plan, places, { f, r, h }), start = sides.map(s => ({ id: s, type: jets[s].type, ...goalOf(jets[s]) }));
  const tugs = Object.values(teams?.tugs ?? {}).slice(0, TUGS).map(({ at }) => ({ f: at.f, r: at.r, h: 0 }));
  const noLift = Object.keys(plan.elevators).filter(no => L.isKept(deck, no) || L.besideOn(deck, no).some(o => o.unit !== undefined));
  let best = null, next = null;
  for (let pass = 0; pass < PASSES || (best.x.waiting.length && pass < PASSES + MORE); pass += 1) { // an order that leaves some behind is none: another is tried
    const x = run({ plan, start, places: goals, tugs: TUGS, tugsAt: tugs.length === TUGS ? tugs : null, rnd: pass < PASSES ? () => 0.5 : Math.random, weight: { next }, noLift }), cost = x.endS + x.waiting.length * WAITING_S;
    if (!best || cost < best.cost) best = { cost, x };
    next = [...x.tows].sort((a, b) => a.callS - b.callS).map(t => t.id);
  }
  const { tows, below, kept } = best.x, moves = below.filter(b => !tows.some(t => t.id === b.id)).map(b => ({ side: b.id, to: null })), towed = [...tows].sort((a, b) => a.callS - b.callS);
  towed.forEach((t, n) => { // one that stands aside for a while is there twice; one that never got on from there is put where there is room left
    const isLast = !towed.slice(n + 1).some(x => x.id === t.id);
    if (!t.isAside || !isLast) moves.push({ side: t.id, to: t.isBelow ? null : place(t.to) });
  });
  const rest = sides.filter(s => !moves.some(m => m.side === s) && !kept.includes(s)), left = places.filter(p => !moves.some(m => m.to && isAt(m.to, p)) && !kept.some(s => isAt(goalOf(jets[s]), p)));
  return [...moves, ...sharedOut(deck, rest, left)];
}

function settle(deck, setFor, { isAnew = false, isWhole = false, untilMs } = {}) {
  const { jets } = deck, isHere = (s) => ['STANDING', 'TOWED'].includes(jets[s].state) && !jets[s].isBelow && !jets[s].isByHand, down = Object.keys(jets).filter(s => isHere(s) && !isMovable(jets[s])).map(side => ({ side, to: null }));
  const sides = Object.keys(jets).filter(s => isMovable(jets[s]));
  if (isAnew) return [...down, ...sharedOut(deck, sides, endOf({ ...deck, jets: {} }, setFor, { more: sides.map(s => jets[s].type), untilMs }))];
  const goes = goesNow(deck, setFor);
  if (!goes.length && !isWhole) return down;
  if (isWhole || goes.length > FEW) return [...down, ...ordered(deck, setFor, sides, endOf(deck, setFor, { untilMs }))];
  const rest = Object.fromEntries(Object.entries(jets).filter(([s]) => !goes.includes(s))), all = endOf({ ...deck, jets: rest }, setFor, { more: goes.map(s => jets[s].type), isSettled: true, untilMs });
  return [...down, ...sharedOut(deck, goes, all.filter(p => !p.isKept))];
}

function placeForOne(deck, type, except = null, more = 0) {
  const jets = Object.fromEntries(Object.entries(deck.jets).filter(([s]) => s !== except)), p = endOf({ ...deck, jets }, deck.setFor, { more: Array(more + 1).fill(type), isSettled: true }).filter(x => !x.isKept)[more];
  return p ? place(p) : null;
}

module.exports = { settle, goesNow, placeForOne };
