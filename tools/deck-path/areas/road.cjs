'use strict';
// The tugs: how big one is, where it drives without a jet, and where a tow and its tug are at each second. Pure.
//   road(plan, from, to, at)   { way: [{ f, r, h }, …], s } round all that is there; `at(seconds)` { jets: [{ type, f, r, h }], tugs: [{ f, r, h }] }; `clearS` so long the end must stay free; null: no way
//   onRoad(way, s) · posAt(legs, s)   { f, r, h[, deg] } so long after it set off: a tow stands STOP_S before each leg, `deg` how the bar is turned
//   tugOf(p)                   where the tug is for a jet { type, f, r, h, deg }, and which way it points
//   toJet(jet, tug) · toTug(tug, tug)   metres between them, negative: one is in the other
module.exports = (CRC) => {
  const D = `${CRC}/src/flight/ship/deck/`, G = require(`${D}geometry.js`), { awayFrom, onBar } = require(`${D}crew-near.js`), CELL = 2, MS = 2.5, STOP_S = 5, F0 = -170, R0 = -46, W = 172, H = 46;
  const AXIS_M = 0.75, ROUND_M = 1.17, SAFE_M = 0.5; // 3.0 by 1.8 m: two circles over its four corners
  const known = new WeakMap(), gap = (a, b) => Math.hypot(a.f - b.f, a.r - b.r), at = (n) => ({ f: F0 + Math.floor(n / H) * CELL, r: R0 + (n % H) * CELL }), cell = (p) => Math.max(0, Math.min(W - 1, Math.round((p.f - F0) / CELL))) * H + Math.max(0, Math.min(H - 1, Math.round((p.r - R0) / CELL)));
  const two = (p) => { const a = (p.h ?? 0) * Math.PI / 180, x = AXIS_M * Math.cos(a), y = AXIS_M * Math.sin(a); return [{ f: p.f + x, r: p.r + y }, { f: p.f - x, r: p.r - y }]; };
  const toJet = (jet, tug) => (gap(jet, tug) > 15 ? gap(jet, tug) - 11 : Math.min(...two(tug).map(p => awayFrom(jet, p))) - ROUND_M);
  const toTug = (a, b) => (gap(a, b) > 8 ? gap(a, b) - 4 : Math.min(...two(a).flatMap(p => two(b).map(q => gap(p, q)))) - 2 * ROUND_M);
  const courseOf = (a, b) => Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI;
  const isDeck = (plan, p) => G.isInside(plan.hull, p) && G.toEdge(plan.hull, p) > 1.5 && !G.isInside(plan.island, p) && G.toEdge(plan.island, p) > 1.5;
  const deckOf = (plan) => { if (!known.has(plan)) known.set(plan, Uint8Array.from({ length: W * H }, (_, n) => (isDeck(plan, at(n)) ? 1 : 0))); return known.get(plan); };
  function onRoad(way, s) { let left = s * MS; for (let i = 1; i < way.length; i += 1) { const [a, b] = [way[i - 1], way[i]], m = gap(a, b); if (left <= m && m > 0) return { f: a.f + (b.f - a.f) * left / m, r: a.r + (b.r - a.r) * left / m, h: courseOf(a, b) }; left -= m; } return way.at(-1); }
  const long = (way) => way.slice(1).reduce((s, p, i) => s + gap(way[i], p), 0) / MS;
  function road(plan, from, to, all, clearS = 0) {
    const ok = deckOf(plan), start = cell(from), end = cell(to), cost = new Float64Array(W * H).fill(Infinity), back = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H), open = [[0, start]], slots = new Map();
    const there = (s) => { const k = Math.round(s); if (!slots.has(k)) slots.set(k, all(k)); return slots.get(k); };
    const isFree = (p, s, more = 0) => { const need = Math.min(gap(p, from), gap(p, to)) < 3 ? 0.1 : SAFE_M + more, x = there(s); return x.jets.every(j => Math.abs(j.f - p.f) > 13 || Math.abs(j.r - p.r) > 13 || toJet(j, p) >= need) && x.tugs.every(t => toTug(t, p) >= need); };
    cost[start] = 0;
    if (gap(from, to) < 0.5) return { way: [from, to], s: 0 };
    while (open.length) { let b = 0; for (let i = 1; i < open.length; i += 1) if (open[i][0] < open[b][0]) b = i; const [, n] = open.splice(b, 1)[0]; if (done[n]) continue; done[n] = 1; if (n === end) break;
      const i = Math.floor(n / H), j = n % H; for (let a = -1; a <= 1; a += 1) for (let c = -1; c <= 1; c += 1) { if ((!a && !c) || i + a < 0 || j + c < 0 || i + a >= W || j + c >= H) continue; const m = (i + a) * H + j + c, v = cost[n] + CELL * Math.hypot(a, c); if (done[m] || v >= cost[m] || (m !== end && (!ok[m] || !isFree({ ...at(m), h: Math.atan2(c, a) * 180 / Math.PI }, v / MS, 0.15)))) continue; cost[m] = v; back[m] = n; open.push([v + gap(at(m), at(end)), m]); } }
    if (!done[end]) return null; const cells = [{ ...to }]; for (let n = back[end]; n >= 0 && n !== start; n = back[n]) cells.unshift(at(n)); cells.unshift({ ...from });
    const isWay = (way, fromS = 0) => { const s1 = long(way); for (let s = 0; s <= s1; s += 0.5) { const p = onRoad(way, s); if (!isDeck(plan, p) && gap(p, from) > 3 && gap(p, to) > 3) return false; if (!isFree(p, fromS + s)) return false; } return true; };
    // straight on as far as nothing is in the way
    const way = [cells[0]]; let i = 0, s = 0; while (i < cells.length - 1) { let k = cells.length - 1; while (k > i + 1 && !isWay([cells[i], cells[k]], s)) k = k - i > 12 ? k - 4 : k - 1; s += gap(cells[i], cells[k]) / MS; i = k; way.push(cells[i]); }
    const sure = isWay(way) ? way : isWay(cells) ? cells : null; if (!sure) return null; const s1 = long(sure); for (let t = s1; t <= clearS; t += 1) if (!isFree(to, t)) return null;
    return { way: sure, s: s1 };
  }
  const mix = (a, b, u) => ({ f: a.f + (b.f - a.f) * u, r: a.r + (b.r - a.r) * u, h: a.h + (((b.h - a.h) % 360 + 540) % 360 - 180) * u, deg: (a.deg ?? 0) + ((b.deg ?? 0) - (a.deg ?? 0)) * u });
  function posAt(legs, s) { let left = s; for (const leg of legs) { left -= STOP_S; if (left < 0) return leg[0]; for (let i = 1; i < leg.length; i += 1) { const m = gap(leg[i - 1], leg[i]) / 2; if (left < m) return mix(leg[i - 1], leg[i], left / m); left -= m; } } return legs.at(-1).at(-1); }
  return { road, onRoad, posAt, toJet, toTug, isDeck, tugOf: (p) => ({ ...onBar(p, p.deg ?? 0), h: p.h + (p.deg ?? 0) }) };
};
