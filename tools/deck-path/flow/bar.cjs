'use strict';
// How the bar is turned on every step of a tow. Pure.
//   barOf(type, legs)            the same legs with `deg`, the bar, and `th`, the tug, both from the jet's nose on: they follow from how the jet turns
//   hookDeg(plan, jet, others)        how the bar is turned where the tug takes it: ahead of the nose, as straight as there is room for; null: no room
module.exports = (CRC) => {
  const { tugAt, turningOf } = require(`${CRC}/src/flight/ship/deck/way-tug.js`);
  const { tugOf, toJet, isDeck } = require('./road.cjs')(CRC), HOOK = [0, 15, -15, 30, -30], NEED_M = 0.5, LEAST_M = 0.25, FAR_M = 30;
  const near = (p, others) => others.filter(o => Math.abs(o.f - p.f) < FAR_M && Math.abs(o.r - p.r) < FAR_M), gap = (a, b) => Math.hypot(a.f - b.f, a.r - b.r);
  const room = (plan, p, deg, by) => { const t = tugOf({ ...p, deg }); if (!isDeck(plan, t)) return -1; let least = 9; for (const o of by) { const d = gap(o, t); if (d - 11 > least || d > 15) continue; least = Math.min(least, toJet(o, t)); if (least < 0) return least; } return least; };
  const hookDeg = (plan, jet, others) => { const by = near(jet, others); return HOOK.find(d => room(plan, jet, d, by) >= NEED_M) ?? HOOK.find(d => room(plan, jet, d, by) >= LEAST_M) ?? null; };
  /** Nothing is looked at here: whether the tug has its room is the way finder's (way-tug.js). */
  const barOf = (type, legs) => legs.map(leg => leg.map((p, i) => { const ks = [[leg[i - 1], p], [p, leg[i + 1]]].filter(([a, b]) => a && b).map(([a, b]) => turningOf(a, b)).filter(k => k !== null), k = ks.length ? ks.reduce((s, x) => s + x, 0) / ks.length : 0, t = tugAt(type, { f: p.f, r: p.r, h: p.h, k }); return { f: p.f, r: p.r, h: p.h, deg: Math.atan(5.5 * k) * 180 / Math.PI, th: t.h - p.h }; }));
  return { barOf, hookDeg };
};
