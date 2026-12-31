'use strict';

// The way a pilot is led on (docs/adr/0238), and the ground he may be on soon. Pure.
//   leadIn(way, p)      { alongM, offM, longM } how far along it he is, how far beside it · pointAt(way, m)   { f, r, h }
//   aheadOf(deck)       [{ side, at: [{ f, r, h, type, m }] }] for each pilot under way, none whose chocks are on: his aircraft on the rest of his way, `m` metres on from where he is
//   mayBeAt(m, seconds)   he can be there by then: he may go at once, or wait

const G = require('./geometry.js');
const { typeOf } = require('./types.js');

const STEP_M = 2.5, FAST_MS = 3, MORE_M = 9; // a little faster than he is led
const known = new WeakMap(); // way -> its points

const turn = (from, to) => ((to - from) % 360 + 540) % 360 - 180;

function leadIn(way, p) {
  let best = { offM: Infinity, alongM: 0 }, gone = 0;
  for (let i = 0; i < way.length; i += 1) {
    if (i > 0) gone += G.gap(way[i - 1], way[i]);
    const offM = G.gap(way[i], p);
    if (offM < best.offM) best = { offM, alongM: gone };
  }
  return { ...best, longM: gone };
}

function pointAt(way, m) {
  let gone = 0;
  for (let i = 1; i < way.length; i += 1) {
    const long = G.gap(way[i - 1], way[i]);
    if (gone + long >= m && long > 0) { const k = (m - gone) / long, a = way[i - 1], b = way[i]; return { f: a.f + (b.f - a.f) * k, r: a.r + (b.r - a.r) * k, h: a.h + turn(a.h, b.h) * k }; }
    gone += long;
  }
  return way.at(-1);
}

function pointsOf(way) {
  if (!known.has(way)) { const { longM } = leadIn(way, way[0]); known.set(way, Array.from({ length: Math.ceil(longM / STEP_M) + 1 }, (_, i) => { const m = Math.min(longM, i * STEP_M); return { ...pointAt(way, m), m }; })); }
  return known.get(way);
}

function aheadOf(deck) {
  return Object.entries(deck.teams?.jobs ?? {}).filter(([, j]) => j.kind === 'GUIDE' && j.state !== 'STOPPED' && j.guide.freeAt !== null).flatMap(([side, { guide }]) => {
    const u = deck.units.find(x => x.unit === deck.jets[side]?.unit);
    if (!u) return [];
    const { alongM } = leadIn(guide.way, u), type = typeOf(u.type) ?? 'F14';
    return [{ side, at: pointsOf(guide.way).filter(q => q.m >= alongM - STEP_M).map(q => ({ ...q, type, m: Math.max(0, q.m - alongM) })) }];
  });
}
const mayBeAt = (m, seconds) => m <= seconds * FAST_MS + MORE_M;

module.exports = { leadIn, pointAt, aheadOf, mayBeAt, turn };
