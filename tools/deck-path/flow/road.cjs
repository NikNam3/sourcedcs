'use strict';
// The tugs: how big one is, where it drives without a jet, and where a tow and its tug are at each second. Pure.
//   road(plan, from, to, at)   { way: [{ f, r, h }, …], s } round all that is there; `at(seconds)` { jets: [{ type, f, r, h }], tugs: [{ f, r, h }], holes: [opening of an elevator that is away] }; `clearS` so long the end must stay free; null: no way
//   onRoad(way, s) · posAt(legs, s)   { f, r, h[, deg] } so long after it set off: a tow stands STOP_S before each leg, `deg` how the bar is turned
//   tugOf(p)                   where the tug is for a jet { type, f, r, h, deg }, and which way it points
//   toJet(jet, tug) · toTug(tug, tug)   metres between them, negative: one is in the other
module.exports = (CRC) => {
  const D = `${CRC}/src/flight/ship/deck/`, G = require(`${D}geometry.js`), { awayFrom, onBar } = require(`${D}crew-near.js`), CELL = 2, MS = 2.5, STOP_S = 5, F0 = -170, R0 = -46, W = 172, H = 46;
  const AXIS_M = 0.75, ROUND_M = 1.17, SAFE_M = 0.5, BY_END_M = 0.25; // 3.0 by 1.8 m: two circles over its four corners
  const known = new WeakMap(), gap = (a, b) => Math.hypot(a.f - b.f, a.r - b.r), at = (n) => ({ f: F0 + Math.floor(n / H) * CELL, r: R0 + (n % H) * CELL }), cell = (p) => Math.max(0, Math.min(W - 1, Math.round((p.f - F0) / CELL))) * H + Math.max(0, Math.min(H - 1, Math.round((p.r - R0) / CELL)));
  const two = (p) => { const a = (p.h ?? 0) * Math.PI / 180, x = AXIS_M * Math.cos(a), y = AXIS_M * Math.sin(a); return [{ f: p.f + x, r: p.r + y }, { f: p.f - x, r: p.r - y }]; };
  const toJet = (jet, tug) => (gap(jet, tug) > 15 ? gap(jet, tug) - 11 : Math.min(...two(tug).map(p => awayFrom(jet, p))) - ROUND_M);
  const toTug = (a, b) => (gap(a, b) > 8 ? gap(a, b) - 4 : Math.min(...two(a).flatMap(p => two(b).map(q => gap(p, q)))) - 2 * ROUND_M);
  /** Whether a tug there is on an elevator (its `opening`), or a corner of it. */
  const isTugOn = (opening, p) => G.isInside(opening, p) || G.toEdge(opening, p) < 1.75;
  const courseOf = (a, b) => Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI;
  const isDeckAt = (plan, p) => G.isInside(plan.hull, p) && G.toEdge(plan.hull, p) > 1.5 && !G.isInside(plan.island, p) && G.toEdge(plan.island, p) > 1.5;
  const halves = new WeakMap(), isDeck = (plan, p) => { let m = halves.get(plan); if (!m) halves.set(plan, m = new Map()); const f = Math.round(p.f * 2), r = Math.round(p.r * 2), k = f * 4096 + r; let v = m.get(k); if (v === undefined) m.set(k, v = isDeckAt(plan, { f: f / 2, r: r / 2 })); return v; }; // by half a metre
  const deckOf = (plan) => { if (!known.has(plan)) known.set(plan, Uint8Array.from({ length: W * H }, (_, n) => (isDeck(plan, at(n)) ? 1 : 0))); return known.get(plan); };
  function onRoad(way, s) { let left = s * MS; for (let i = 1; i < way.length; i += 1) { const [a, b] = [way[i - 1], way[i]], m = gap(a, b); left -= (a.waitS ?? 0) * MS; if (left < 0) return { ...a, h: a.h ?? courseOf(a, b) }; if (left <= m && m > 0) return { f: a.f + (b.f - a.f) * left / m, r: a.r + (b.r - a.r) * left / m, h: courseOf(a, b) }; left -= m; } return way.at(-1); }
  /** What of it is driven after s seconds; `waitS` of a point: so long it stands there. */
  function driven(way, s) { let left = s * MS; const out = [way[0]]; for (let i = 1; i < way.length; i += 1) { const a = way[i - 1], m = gap(a, way[i]), w = (a.waitS ?? 0) * MS; if (left < w) { out[out.length - 1] = { ...a, waitS: left / MS }; return out; } left -= w; if (left <= m) return [...out, onRoad(way, s)]; left -= m; out.push(way[i]); } return out; }
  const long = (way) => way.slice(1).reduce((s, p, i) => s + gap(way[i], p), 0) / MS;
  function road(plan, from, goal, all, clearS = 0) {
    const isAny = typeof goal === 'function'; let to = isAny ? null : goal; const ok = deckOf(plan), start = cell(from), end = isAny ? -1 : cell(to), cost = new Float64Array(W * H).fill(Infinity), back = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H), open = [[0, start]], slots = new Map();
    const there = (s) => { const k = Math.round(s * 4) / 4; if (!slots.has(k)) slots.set(k, all(k)); return slots.get(k); };
    // it may set off as near as it stands
    const own = there(0), byStart = Math.min(BY_END_M, Math.max(-0.6, Math.min(...own.jets.map(j => toJet(j, from)), ...own.tugs.map(t => toTug(t, from))) - 0.05));
    const isFree = (p, s, more = 0) => { const x = there(s), need = gap(p, from) < 3 ? byStart : to && gap(p, to) < 3 ? BY_END_M : SAFE_M + more; return !(x.holes?.length && gap(p, from) >= 0.5 && x.holes.some(o => isTugOn(o, p))) && x.jets.every(j => Math.abs(j.f - p.f) > 13 || Math.abs(j.r - p.r) > 13 || toJet(j, p) >= need) && x.tugs.every(t => toTug(t, p) >= need); };
    cost[start] = 0; let endAt = end;
    if (to && gap(from, to) < 0.5) return { way: [from, to], s: 0 };
    const whole = () => {
      if (endAt < 0 || !done[endAt]) return null; const cells = [{ ...to }]; for (let n = back[endAt]; n >= 0 && n !== start; n = back[n]) cells.unshift(at(n)); cells.unshift({ ...from });
      const isWay = (way, fromS = 0) => { const s1 = long(way); for (let s = 0; s <= s1; s += 0.25) { const p = onRoad(way, s); if (!isDeck(plan, p) && gap(p, from) > 3 && gap(p, to) > 3) return false; if (!isFree(p, fromS + s)) return false; } return true; };
      // straight on as far as nothing is in the way
      const way = [cells[0]]; let i = 0, s = 0; while (i < cells.length - 1) { let k = cells.length - 1; while (k > i + 1 && !isWay([cells[i], cells[k]], s)) k = k - i > 12 ? k - 4 : k - 1; s += gap(cells[i], cells[k]) / MS; i = k; way.push(cells[i]); }
      const sure = isWay(way) ? way : isWay(cells) ? cells : null; if (!sure) return null; const s1 = long(sure); for (let t = s1; t <= Math.max(clearS, s1 + 1); t += 0.5) if (!isFree(to, t)) return null;
      return { way: sure, s: s1 };
    };
    while (open.length) { let b = 0; for (let i = 1; i < open.length; i += 1) if (open[i][0] < open[b][0]) b = i; const [, n] = open.splice(b, 1)[0]; if (done[n]) continue; done[n] = 1; if (n === end) break; if (isAny && n !== start && goal(at(n))) { const q = { ...at(n), h: back[n] >= 0 ? courseOf(at(back[n]), at(n)) : from.h }, s = cost[n] / MS; let isOpen = true; for (let t = Math.floor(s); isOpen && t <= Math.max(clearS, s + 1); t += 2) isOpen = isFree(q, t, 0.15); if (isOpen) { to = q; endAt = n; const way = whole(); if (way) return way; to = null; endAt = -1; } } // the next nearest one, if this one cannot be driven to after all
      const i = Math.floor(n / H), j = n % H; for (let a = -1; a <= 1; a += 1) for (let c = -1; c <= 1; c += 1) { if ((!a && !c) || i + a < 0 || j + c < 0 || i + a >= W || j + c >= H) continue; const m = (i + a) * H + j + c, v = cost[n] + CELL * Math.hypot(a, c); if (done[m] || v >= cost[m] || (m !== end && (!ok[m] || !isFree({ ...at(m), h: Math.atan2(c, a) * 180 / Math.PI }, v / MS, 0.15)))) continue; const p0 = n === start ? from : at(n), h = Math.atan2(at(m).r - p0.r, at(m).f - p0.f) * 180 / Math.PI; if (!isFree({ f: p0.f, r: p0.r, h }, cost[n] / MS) || [0.25, 0.5, 0.75].some(u => !isFree({ f: p0.f + (at(m).f - p0.f) * u, r: p0.r + (at(m).r - p0.r) * u, h }, (cost[n] + (v - cost[n]) * u) / MS))) continue; // it turns there too
         cost[m] = v; back[m] = n; open.push([v + (isAny ? 0 : gap(at(m), at(end))), m]); } }
    return whole();
  }
  const mix = (a, b, u) => ({ f: a.f + (b.f - a.f) * u, r: a.r + (b.r - a.r) * u, h: a.h + (((b.h - a.h) % 360 + 540) % 360 - 180) * u, deg: (a.deg ?? 0) + ((b.deg ?? 0) - (a.deg ?? 0)) * u, th: (a.th ?? 0) + ((b.th ?? 0) - (a.th ?? 0)) * u });
  function posAt(legs, s) { let left = s; for (const leg of legs) { left -= STOP_S; if (left < 0) { const { was } = leg[0]; return was ? mix({ ...leg[0], ...was }, leg[0], 1 + left / STOP_S) : leg[0]; } /* the tug drives round the nose */ for (let i = 1; i < leg.length; i += 1) { const m = gap(leg[i - 1], leg[i]) / 2; if (left < m) return mix(leg[i - 1], leg[i], left / m); left -= m; } } return legs.at(-1).at(-1); }
  return { road, onRoad, driven, isTugOn, posAt, toJet, toTug, isDeck, tugOf: (p) => ({ ...onBar(p, p.deg ?? 0), h: p.h + (p.th ?? p.deg ?? 0) }) };
};
