'use strict';
// The whole respot, settled before the first tug moves: who goes where, in which order, which tug, over which ways. Pure, but for the clock that says when to stop looking.
//   planFor({ plan, start, places, tugs, seed, untilMs, clockMs })   { moves: [{ side, to }], work, minutes } or null: no order found that brings everybody there
//     start   [{ id, type, f, r, h }] the jets on deck · places  [{ type, f, r, h, round, on }] where jets are to stand (fill.js) · tugs  [{ id, f, r, h }] those that tow
//     work    { tasks, order } of lists.js, `order` by tug id and `LIFT<no>`: what doing.js carries out
// Each try is a whole respot carried out in the head (run.js) with other weights; the quickest is taken. The second and third pass of one know who comes next.

const { run, order } = require('./run.js'), { listsOf } = require('./lists.js');

const PASSES = 3, WAITING_S = 5000, THROUGH_S = 2000;

function randomOf(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
const weightsBy = (rnd) => ({ near: 0.9 + rnd() * 0.6, deep: rnd() * 80, frees: rnd() * 60, noise: rnd() * 60, below: 40 + rnd() * 60, middle: 40 + rnd() * 80, row: 60 + rnd() * 100, isStrict: rnd() < 0.15, liftsLast: 0, chain: 60 + rnd() * 90, patience: 45 + rnd() * 45 });
const costOf = (x) => x.endS + x.waiting.length * WAITING_S + x.tows.filter(t => t.isThrough).length * THROUGH_S;

function planFor({ plan, start, places, out, tugs, seed = 1, untilMs = 0, clockMs = () => performance.now() }) {
  const rnd = randomOf(seed), goals = order(plan, places, out), ends = clockMs() + untilMs;
  let best = null;
  for (let n = 0; n === 0 || clockMs() < ends; n += 1) {
    const weight = n === 0 && seed === 1 ? {} : weightsBy(rnd);
    let next = null;
    for (let pass = 0; pass < PASSES; pass += 1) {
      const x = run({ plan, start, places: goals, tugs: tugs.length, tugsAt: tugs.map(({ f, r, h }) => ({ f, r, h: h ?? 0 })), rnd, weight: { ...weight, next } }), cost = costOf(x);
      if (pass > 0 && (!best || cost < best.cost)) best = { cost, x };
      next = [...x.tows].sort((a, b) => a.callS - b.callS).map(t => t.id);
    }
  }
  if (best.x.waiting.length) return null;
  return handed(plan, best.x, start, tugs);
}

const placeOf = ({ f, r, h }) => ({ f, r, h: ((h % 360) + 360) % 360 });
/** What the scheduler gets of it. */
function handed(plan, found, start, tugs) {
  const { tasks, order: lists } = listsOf(plan, found, start), idOf = (by) => (by.startsWith('TUG') ? tugs[Number(by.slice(3)) - 1].id : by);
  const slim = Object.fromEntries(Object.entries(tasks).map(([id, t]) => [id, { by: idOf(t.by), kind: t.kind, needs: t.needs.map(([m, x, d]) => [m, x, d === Infinity ? null : d]), ...(t.kind === 'RIDE' ? { no: t.no, sides: t.sides } : { longM: t.longM }), ...(t.kind === 'DRIVE' ? { road: t.road.map(({ f, r }) => ({ f, r })) } : {}), ...(t.kind === 'TOW' ? { side: t.side, to: placeOf(t.to), isBelow: t.isBelow, legs: t.legs.map(l => l.map(placeOf)) } : {}) }]));
  const last = new Map(found.tows.map(t => [t.id, t.isBelow ? null : placeOf(t.to)]));
  return { moves: [...last].map(([side, to]) => ({ side, to })).concat(found.below.filter(b => !last.has(b.id)).map(b => ({ side: b.id, to: null }))), work: { tasks: slim, order: Object.fromEntries(Object.entries(lists).map(([by, ids]) => [idOf(by), ids])) }, minutes: found.endS / 60 };
}

module.exports = { planFor, handed };
