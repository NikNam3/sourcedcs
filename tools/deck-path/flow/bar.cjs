'use strict';
// How the bar is turned on every step of a tow. Pure.
//   barOf(type, legs)            the same legs with `deg`, the bar, and `th`, the tug, both from the jet's nose on: they follow from how the jet turns
//   hookDeg(plan, jet, others)        how the bar is turned where the tug takes it: ahead of the nose, as straight as there is room for; null: no room
module.exports = (CRC) => {
  const { onBar } = require(`${CRC}/src/flight/ship/deck/crew-near.js`), WHEEL_M = 5.5, TURNING_M = 5; // the bar is turned over so many metres of the way, not at once
  const { tugOf, toJet, isDeck } = require('./road.cjs')(CRC), HOOK = [0, 15, -15, 30, -30], NEED_M = 0.5, LEAST_M = 0.25, FAR_M = 30;
  const near = (p, others) => others.filter(o => Math.abs(o.f - p.f) < FAR_M && Math.abs(o.r - p.r) < FAR_M), gap = (a, b) => Math.hypot(a.f - b.f, a.r - b.r);
  const room = (plan, p, deg, by) => { const t = tugOf({ ...p, deg }); if (!isDeck(plan, t)) return -1; let least = 9; for (const o of by) { const d = gap(o, t); if (d - 11 > least || d > 15) continue; least = Math.min(least, toJet(o, t)); if (least < 0) return least; } return least; };
  const hookDeg = (plan, jet, others) => { const by = near(jet, others); return HOOK.find(d => room(plan, jet, d, by) >= NEED_M) ?? HOOK.find(d => room(plan, jet, d, by) >= LEAST_M) ?? null; };
  const longs = new Map(), longOf = (type) => { if (!longs.has(type)) longs.set(type, onBar({ type, f: 0, r: 0, h: 0 }, 0).f - WHEEL_M); return longs.get(type); }, wheelDeg = (k) => Math.atan(WHEEL_M * k) * 180 / Math.PI, rad = (d) => d * Math.PI / 180, deg = (a) => a * 180 / Math.PI, turn = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
  /** One leg: at(m) the jet with its bar so far along. */
  function legOf(type, leg) {
    const ms = [0], bends = []; for (let i = 1; i < leg.length; i += 1) { const a = leg[i - 1], b = leg[i], m = gap(a, b), by = turn(a.h, b.h), isBack = (b.f - a.f) * Math.cos(rad(a.h + by / 2)) + (b.r - a.r) * Math.sin(rad(a.h + by / 2)) < 0; ms.push(ms[i - 1] + m); bends.push(m > 0.05 ? wheelDeg(Math.max(-0.25, Math.min(0.25, rad(by) / m * (isBack ? -1 : 1)))) : 0); }
    const long = ms.at(-1), sums = [0]; for (let i = 0; i < bends.length; i += 1) sums.push(sums[i] + bends[i] * (ms[i + 1] - ms[i]));
    const seg = (m) => { let a = 0, b = ms.length - 1; while (b - a > 1) { const c = (a + b) >> 1; if (ms[c] <= m) a = c; else b = c; } return a; }, sum = (m) => { const i = seg(m); return sums[i] + (bends[i] ?? 0) * (m - ms[i]); };
    const barAt = (m) => { const a = Math.max(0, m - TURNING_M / 2), b = Math.min(long, m + TURNING_M / 2); return b - a < 0.01 ? 0 : (sum(b) - sum(a)) / (b - a); };
    const place = (m) => { const i = seg(m), a = leg[i], b = leg[i + 1] ?? a, u = ms[i + 1] > ms[i] ? (m - ms[i]) / (ms[i + 1] - ms[i]) : 0; return { type, f: a.f + (b.f - a.f) * u, r: a.r + (b.r - a.r) * u, h: a.h + turn(a.h, b.h) * u, deg: barAt(m) }; };
    const at = (m) => { const p = place(m), u = tugOf({ ...place(Math.max(0, m - 0.4)), th: 0 }), v = tugOf({ ...place(Math.min(long, m + 0.4)), th: 0 }); let th = gap(u, v) < 0.02 ? p.deg : turn(p.h, deg(Math.atan2(v.r - u.r, v.f - u.f))); if (Math.abs(turn(p.deg, th)) > 90) th = turn(0, th + 180); return { ...p, th }; };
    return { ms, long, at };
  }
  /** Nothing is looked at here: whether the tug has its room is the way finder's (way-tug.js). `start`: how the bar is turned where the tug took it. */
  function barOf(type, legs, start = 0) {
    let was = { deg: start, th: start };
    return legs.map((leg) => { const its = legOf(type, leg), before = was, out = leg.map((p, i) => { const x = its.at(its.ms[i]); return { f: p.f, r: p.r, h: p.h, deg: x.deg, th: x.th, ...(i ? {} : { was: before }) }; }); was = { deg: out.at(-1).deg, th: out.at(-1).th }; return out; });
  }
  return { barOf, hookDeg };
};
