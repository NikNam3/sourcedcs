'use strict';
// How the bar is turned on every step of a tow, so that the tug never comes through somebody, between two steps neither. Pure.
//   barOf(plan, type, legs, others)   the same legs with `deg` at each place, or null: the tug does not get along there, a tow needs another way
//   hookDeg(plan, jet, others)        how the bar is turned where the tug takes it: ahead of the nose, as straight as there is room for; null: no room
// The straightest one over the whole way at once. It turns TURN_DEG a step at the most (its end is 6 m from the nose wheel: 30 degrees would be 4.6 m/s sideways), and the place half way is looked at too.
module.exports = (CRC) => {
  const { tugOf, toJet, isDeck } = require('./road.cjs')(CRC), DEGS = [-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75], HOOK = [0, 15, -15, 30, -30], TURN_DEG = 15, NEED_M = 0.5, LEAST_M = 0.25, END_M = 10, FAR_M = 30;
  const near = (p, others) => others.filter(o => Math.abs(o.f - p.f) < FAR_M && Math.abs(o.r - p.r) < FAR_M), gap = (a, b) => Math.hypot(a.f - b.f, a.r - b.r);
  const room = (plan, p, deg, by) => { const t = tugOf({ ...p, deg }); if (!isDeck(plan, t)) return -1; let least = 9; for (const o of by) { const d = gap(o, t); if (d - 11 > least || d > 15) continue; least = Math.min(least, toJet(o, t)); if (least < 0) return least; } return least; };
  const hookDeg = (plan, jet, others) => { const by = near(jet, others); return HOOK.find(d => room(plan, jet, d, by) >= NEED_M) ?? HOOK.find(d => room(plan, jet, d, by) >= LEAST_M) ?? null; };
  const half = (a, b) => ({ type: a.type, f: (a.f + b.f) / 2, r: (a.r + b.r) / 2, h: a.h + (((b.h - a.h) % 360 + 540) % 360 - 180) / 2 });
  function barOf(plan, type, legs, others) {
    const all = legs.flatMap((leg, k) => leg.map((p, i) => ({ ...p, type, isNewLeg: k > 0 && i === 0 }))), from = all[0], to = all.at(-1), start = hookDeg(plan, from, others); if (start === null) return null;
    const ownAt = (e) => { const by = near(e, others); return Math.max(LEAST_M, Math.min(NEED_M, Math.max(...DEGS.map(d => room(plan, e, d, by))) - 0.02)); }, own = [ownAt(from), ownAt(to)], need = (p) => Math.min(gap(p, from) < END_M ? own[0] : NEED_M, gap(p, to) < END_M ? own[1] : NEED_M);
    let last = DEGS.map(d => (d === start ? 0 : Infinity)); const froms = [null];
    for (let n = 1; n < all.length; n += 1) {
      const p = all[n], q = all[n - 1]; if (p.isNewLeg) { froms.push(DEGS.map((_, i) => i)); continue; } // it stands there: the bar as it is
      const m = half(q, p), byP = near(p, others), byM = byP.length ? near(m, others) : byP, needP = need(p), rooms = DEGS.map(() => null), mids = new Map(), isMid = (deg) => { if (!mids.has(deg)) mids.set(deg, !byM.length || room(plan, m, deg, byM) >= needP - 0.15); return mids.get(deg); }, c = [], f = [];
      DEGS.forEach((deg, i) => { let best = Infinity, b = -1; for (let j = Math.max(0, i - 1); j <= Math.min(DEGS.length - 1, i + 1); j += 1) { const v = last[j] + (i === j ? 0 : 4); if (v < best) { rooms[i] ??= room(plan, p, deg, byP); if (rooms[i] < needP) break; if (isMid((deg + DEGS[j]) / 2)) { best = v; b = j; } } } c.push(best + Math.abs(deg) * 0.1); f.push(b); });
      if (c.every(v => v === Infinity)) return null; last = c; froms.push(f);
    }
    let i = last.map((v, k) => [v + Math.abs(DEGS[k]), k]).sort((a, b) => a[0] - b[0])[0][1]; if (last[i] === Infinity) return null;
    const degs = []; for (let n = all.length - 1; n >= 0; n -= 1) { degs[n] = DEGS[i]; if (n) i = froms[n][i]; } let n = 0; return legs.map(leg => leg.map(p => ({ f: p.f, r: p.r, h: p.h, deg: degs[n++] })));
  }
  return { barOf, hookDeg };
};
