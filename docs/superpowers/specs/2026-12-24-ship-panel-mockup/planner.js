'use strict';
// Plans the ship's track to the windows of the events. Pure. NM from the ship's middle, MID (x east, y north), minutes, degrees true.
const SHIP = { R: 0.5, TURN_KT: 15, MAX_KT: 30, MIN_KT: 5, WMIN: 22, SOUTH: 34 + 27 / 60, BOW: 15, STACK: 39, STEADY: 5, GAP: 5, LOCK: 20, HOLD: 25, MID: [35.04, 34.82], K: Math.cos(35 * Math.PI / 180) };
const makePlanner = (GRID) => {
  const root = Math.sqrt, max = Math.max, dist = (a, b) => root(a * a + b * b); // Math.hypot is slow, and this runs often
  const rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI, n360 = (d) => ((d % 360) + 360) % 360, T2 = 2 * Math.PI, mod = (a) => ((a % T2) + T2) % T2;
  const { R, TURN_KT, MAX_KT, MIN_KT, BOW, STACK, STEADY, GAP, HOLD, MID, K } = SHIP, R9 = rad(9);
  const cell = (x, y) => { const i = Math.round((MID[0] + y / 60 - GRID.la0) / GRID.G), j = Math.round((MID[1] + x / 60 / K - GRID.lo0) / GRID.G); return i < 0 || j < 0 || i >= GRID.N || j >= GRID.M ? -1 : i * GRID.M + j; };
  // per course: NM clear astern [0] and ahead [1] of each cell; below 0 the carrier may not be there (outside the airspace, or 12 NM off a coast)
  const Q = Object.fromEntries(Object.entries(GRID.Q).map(([c, two]) => [c, two.map(t => Int8Array.from(t, x => x.charCodeAt(0) - 48))]));
  const inSea = (p) => { const c = cell(p.x, p.y); return c >= 0 && Q[0][1][c] >= 0; };

  /** One step along a track: S straight, R/L a turn, `nm` along it; a number behind the letter is a turn's own radius, R1.5. */
  function step(p, kind, nm) {
    const h = rad(p.h), R = +kind.slice(1) || SHIP.R;
    if (kind === 'S') return { x: p.x + nm * Math.sin(h), y: p.y + nm * Math.cos(h), h: p.h };
    const s = kind[0] === 'R' ? 1 : -1, g = h + s * nm / R;
    return { x: p.x + s * R * (Math.cos(h) - Math.cos(g)), y: p.y - s * R * (Math.sin(h) - Math.sin(g)), h: n360(deg(g)) };
  }
  /** Is a leg clear from its first to its last minute: BOW ahead, and with `stack` STACK astern? */
  function fits(p, crs, nm, stack) {
    const q = Q[Math.round(n360(crs) / 10) * 10 % 360];
    for (const f of [0, 0.5, 1]) { const e = step({ ...p, h: crs }, 'S', nm * f), c = cell(e.x, e.y); if (c < 0 || q[1][c] < BOW || (stack && q[0][c] < STACK)) return false; }
    return true;
  }
  /** The wind over the deck: `along` the angled deck (headwind above 0), `cross` from the right above 0. */
  function wod(hdg, kt, wind, gust = 0) {
    const w = wind.kt + gust, a = w * Math.cos(rad(wind.from)) + kt * Math.cos(rad(hdg)), b = w * Math.sin(rad(wind.from)) + kt * Math.sin(rad(hdg));
    const q = dist(a, b), rel = n360(deg(Math.atan2(b, a)) - hdg);
    return { kt: q, rel, along: q * Math.cos(rad(rel + 9)), cross: q * Math.sin(rad(rel + 9)) };
  }
  /** Courses and speeds with an allowed wind over the deck, each with what it costs. */
  function headings(wind) {
    const out = [];
    for (const target of [Math.max(27, SHIP.WMIN), ...[24, 22].filter(t => t > SHIP.WMIN), ...(SHIP.WMIN < 27 ? [SHIP.WMIN] : [])]) {
      const T = Math.max(SHIP.WMIN, target - wind.gust / 2), ideal = wind.kt < 7 ? 0 : deg(Math.asin(Math.min(1, T * Math.sin(R9) / wind.kt)));
      for (let k = 0; k <= 180; k += k < 20 ? 5 : 10) for (const bend of k && k < 180 ? [k, -k] : [k]) {
        const d = rad(ideal + bend), kt = Math.max(MIN_KT, (T - wind.kt * Math.sin(d) * Math.sin(R9)) / Math.cos(R9) - wind.kt * Math.cos(d));
        const crs = n360(wind.from + ideal + bend), w = wod(crs, kt, wind), g = wod(crs, kt, wind, wind.gust);
        if (kt <= MAX_KT && w.along >= SHIP.WMIN - 0.1 && Math.max(Math.abs(w.cross), Math.abs(g.cross)) <= 7) out.push({ crs, kt, cost: k + (27 - target) * 8 });
      }
    }
    return out;
  }
  /** Every turn-straight-turn way from one pose to another (Dubins). */
  function ways(p, e) {
    const dx = (e.x - p.x) / R, dy = (e.y - p.y) / R, d = dist(dx, dy), th = Math.atan2(dy, dx), a = mod(rad(90 - p.h) - th), b = mod(rad(90 - e.h) - th);
    const sa = Math.sin(a), sb = Math.sin(b), ca = Math.cos(a), cb = Math.cos(b), c = Math.cos(a - b), out = [];
    const add = (k1, t, s, k2, q) => out.push([[k1, mod(t) * R], ['S', s * R], [k2, mod(q) * R]].map(([k, n]) => [k, k !== 'S' && n > T2 * R - 1e-6 ? 0 : n]));
    let s2 = 2 + d * d - 2 * c + 2 * d * (sa - sb), m;
    if (s2 >= 0) { m = Math.atan2(cb - ca, d + sa - sb); add('L', m - a, Math.sqrt(s2), 'L', b - m); }
    s2 = 2 + d * d - 2 * c + 2 * d * (sb - sa);
    if (s2 >= 0) { m = Math.atan2(ca - cb, d - sa + sb); add('R', a - m, Math.sqrt(s2), 'R', m - b); }
    s2 = d * d - 2 + 2 * c + 2 * d * (sa + sb);
    if (s2 >= 0) { const s = Math.sqrt(s2); m = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, s); add('L', m - a, s, 'R', m - b); }
    s2 = d * d - 2 + 2 * c - 2 * d * (sa + sb);
    if (s2 >= 0) { const s = Math.sqrt(s2); m = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, s); add('R', a - m, s, 'L', b - m); }
    return out;
  }
  /** The best way there in `avail` minutes: its parts with speeds, and how late it comes. */
  function transit(p, e, avail) {
    let best = null;
    const all = ways(p, e).map(w => { const turn = (w[0][1] + w[2][1]) / TURN_KT * 60, late = Math.max(0, turn + w[1][1] / MAX_KT * 60 - avail); return { cost: late * 5 + turn + w[1][1], late, turn, w }; });
    for (const o of all.sort((a, b) => a.cost - b.cost)) {
      if (best && o.cost >= best.cost) break;
      let q = p; o.off = 0;
      for (const [k, n] of o.w) if (n > 1e-4) { const m = Math.max(k === 'S' ? 1 : 4, Math.ceil(n / 2)); for (let i = 1; i <= m; i++) { const s = step(q, k, n * i / m); if (!inSea(s)) o.off++; if (i === m) q = s; } }
      o.cost += o.off * 1000; if (!best || o.cost < best.cost) best = o;
    }
    let spare = avail - best.turn; const parts = [], ring = T2 * R / TURN_KT * 60, s = best.w[1][1];
    while (!best.late && spare > ring + 1 && s / spare * 60 < MIN_KT) { parts.push(['R', T2 * R, TURN_KT]); spare -= ring; }
    const kt = best.late ? MAX_KT : Math.min(MAX_KT, Math.max(1, s / Math.max(0.01, spare) * 60));
    for (const [k, n] of best.w) if (n > 1e-4) parts.push([k, n, k === 'S' ? kt : TURN_KT]);
    return { parts, late: best.late, kt, off: best.off };
  }
  const SPOTS = [], whole = Object.fromEntries(Object.entries(Q).map(([c, two]) => [c, two.map(q => q.slice())]));
  /** The carrier's own southern border; the stack behind it and the departures ahead may go beyond. */
  function setSouth(lat) {
    SHIP.SOUTH = lat; const n = GRID.M * Math.max(0, Math.ceil((lat - GRID.la0) / GRID.G)); SPOTS.length = 0;
    for (const c of Object.keys(Q)) Q[c].forEach((q, k) => { q.set(whole[c][k]); q.fill(-1, 0, n); });
    for (let i = 0; i < GRID.N; i++) for (let j = i % 2; j < GRID.M; j += 2) { const c = i * GRID.M + j; if (Q[0][1][c] >= 0) SPOTS.push({ x: (GRID.lo0 + j * GRID.G - MID[1]) * 60 * K, y: (GRID.la0 + i * GRID.G - MID[0]) * 60, c }); }
  }
  setSouth(SHIP.SOUTH);
  /** Where a recovery of 40 minutes could start in this wind without bending the course much: what the ship must be able to get back to. */
  function goodStarts(wind) {
    const all = headings(wind), least = Math.min(...all.map(h => h.cost));
    const near = all.filter(h => h.cost <= least + 15); return SPOTS.filter(s => near.some(h => fits(s, h.crs, h.kt * 0.75, true)));
  }
  /** Turning onto a course right here, either way: the quickest start there is. */
  function here(p, crs) {
    return ['R', 'L'].map(k => { const a = rad(n360(k === 'R' ? crs - p.h : p.h - crs)), e = step(p, k, a * R); return { x: e.x, y: e.y, c: cell(e.x, e.y), mins: a * R / TURN_KT * 60 }; });
  }

  /**
   * A leg of `mins` on course: where it starts, course and speed. Shorter than asked (`cut`) only when allowed and nothing holds it.
   * o: { p, mins, avail, wind, stack, axis, after, starts, kept?, mayCut? }; `after` minutes from its end the ship must be able to start again at one of `starts`
   */
  function chooseLeg({ p, mins, avail, wind, stack, axis, after, starts, kept, mayCut }) {
    const able = kept ? [kept] : headings(wind), lost = !inSea(p), hurry = 0.3 + 9.7 * Math.min(1, max(0, (60 - avail) / 35)); // per degree: with little time the escorts cannot follow a big change
    for (let cut = 0; cut === 0 || (mayCut && cut < mins - STEADY); cut += 5) {
      const open = mins - cut; let list = [], least = 1e9;
      for (const h of able) {
        const swing = Math.abs((h.crs - axis + 540) % 360 - 180) * hurry; // the escorts must get round to their new stations
        const nm = h.kt * open / 60, end = step({ x: 0, y: 0, h: h.crs }, 'S', nm), q = Q[Math.round(h.crs / 10) * 10 % 360], ahead = Math.min(60, nm + BOW);
        for (const s of kept?.start ? [{ ...kept.start, c: cell(kept.start.x, kept.start.y) }] : SPOTS.concat(here(p, h.crs))) {
          if (s.c < 0 || q[1][s.c] < ahead || (stack && q[0][s.c] < STACK)) continue; // the quick half of fits(): this runs a hundred thousand times
          const d = dist(s.x - p.x, s.y - p.y), late = max(0, (s.mins ?? d / MAX_KT * 60 + 14) - avail), slow = max(0, 6 - d / max(1, avail - 16) * 60);
          const cost = late * 100 + (h.cost ?? 0) + swing + dist(s.x + end.x / 2, s.y + end.y / 2) * 0.3 + slow * 2;
          if (cost < least + 60 && fits(s, h.crs, nm, stack)) { least = Math.min(least, cost); list.push({ h, s, end, swing, cost }); }
        }
      }
      let best = null;
      for (const c of list.sort((a, b) => a.cost - b.cost).slice(0, 80)) {
        const start = { x: c.s.x, y: c.s.y, h: c.h.crs }, way = transit(p, start, avail); if (way.off && !lost) continue;
        let back = 1e9; const X = start.x + c.end.x, Y = start.y + c.end.y; for (const g of starts) { const u = g.x - X, v = g.y - Y, q = u * u + v * v; if (q < back) back = q; } back = root(back);
        const cost = way.late * 100 + Math.max(0, back / MAX_KT * 60 + 14 - after) * 20 + (c.h.cost ?? 0) + c.swing + c.cost % 100 * 0.2;
        if (!best || cost < best.cost) best = { cost, start, way, crs: c.h.crs, kt: c.h.kt, cut };
      }
      if (best) return best;
    }
    return null;
  }
  /** How many minutes a leg can go on from here before it is no longer clear. */
  function room(p, crs, kt, stack) { let m = 0; while (m < 240 && fits(p, crs, kt * (m + 1) / 60, stack)) m++; return m; }

  /** When each window of a leg runs, one after the other: none starts before its time or less than GAP after the one before it. */
  function schedule(windows, first) { let c = first; return windows.map(w => { const from = Math.max(w.at, c), e = from + w.len; c = e + GAP; return { w, s: from, e }; }); }

  /**
   * Windows less than HOLD apart share one leg; further apart the ship runs back between them.
   * @param {{ now, pose, windows, wind, axis, deckAt, run?, kept? }} o a window is { key, kind: 'launch'|'recover', at, len, s? }, `s` once it has started;
   *   `run` { crs, kt, fitTo, stack } while the ship is on its leg; `kept` { crs, kt, start } once the next leg is fixed
   * @returns {{ segs, legs, info }} info by window key: { s, e, late, cut, leg }
   */
  function plan({ now, pose, windows, wind, run, kept, axis, deckAt = 0 }) {
    const segs = [], legs = [], info = {}, queue = [...windows].sort((a, b) => (b.s !== undefined) - (a.s !== undefined) || a.at - b.at || (a.kind === 'launch' ? -1 : 1)); let t = now, p = pose;
    const needs = (ws) => ws.some(w => w.kind === 'recover'), starts = goodStarts(wind);
    const put = (kind, nm, kt, mins, leg, on) => { segs.push({ t0: t, t1: t + mins, from: p, kind, nm, kt, leg, on }); p = step(p, kind, nm); t += mins; };
    const book = (leg, times, close) => { for (const { w, s, e } of times) info[w.key] = { s, e: Math.min(e, Math.max(s, close)), late: s - w.at, cut: Math.max(0, e - close), leg }; };
    /** Nothing to do: laps through the middle, along the wind, until `until`. */
    const loiter = (until, leg) => {
      const h = n360(wind.from), a = step(step({ x: 0, y: 0, h: n360(h - 90) }, 'S', R), 'S', 0), s = step({ ...a, h: n360(h + 180) }, 'S', 4), spots = [{ x: s.x, y: s.y }, ...starts.filter((_, i) => i % 5 === 0).sort((u, v) => dist(u.x - p.x, u.y - p.y) - dist(v.x - p.x, v.y - p.y)).slice(0, 30)];
      const lap = (q) => [0, 4, 8].every(n => { const u = step({ ...q, h }, 'S', n); return inSea(u) && inSea(step({ ...u, h: n360(h + 90) }, 'S', 2 * R)); });
      let way = null; for (const q of spots) { if (!lap(q)) continue; const o = transit(p, { x: q.x, y: q.y, h }, 0); if (!way || o.off < way.off) way = o; if (!way.off) break; }
      way ??= transit(p, { ...spots[0], h }, 0);
      for (const [k, nm] of way.parts) put(k, nm, k === 'S' ? 12 : TURN_KT, nm / (k === 'S' ? 12 : TURN_KT) * 60, leg, false);
      while (t < until) for (const [k, nm, kt] of [['S', 8, 10], ['R', Math.PI * R, TURN_KT], ['S', 8, 10], ['R', Math.PI * R, TURN_KT]]) if (t < until) put(k, nm, kt, nm / kt * 60, leg, false);
    };
    if (run) {
      const free = now + room(pose, run.crs, run.kt, false), clear = now + room(pose, run.crs, run.kt, true), times = []; let c = now, last = Math.max(run.fitTo, free);
      while (queue.length) {
        const w = queue[0], s = w.s ?? Math.max(w.at, times.length ? c + GAP : Math.max(c, deckAt)), e = s + w.len, lim = Math.min(last, needs([w]) ? Math.max(run.stack ? run.fitTo : 0, clear) : last);
        if (w.s === undefined && (s - c > HOLD || e > lim)) break;
        times.push({ w, s, e }); last = lim; c = Math.max(now, Math.min(e, last)); queue.shift();
      }
      if (times.length) { const leg = { crs: run.crs, kt: run.kt, close: c, mustTurn: last, on: true, times }; legs.push(leg); book(leg, times, last); if (c > now) put('S', run.kt * (c - now) / 60, run.kt, c - now, 0, true); }
    }
    while (queue.length) {
      const first = Math.max(queue[0].at, t + STEADY), group = []; let c = first;
      while (queue.length && Math.max(queue[0].at, c) - c <= HOLD) { const w = queue.shift(); group.push(w); c = Math.max(w.at, c) + w.len + GAP; }
      if (first - t > 150) loiter(first - 120, legs.length); const at = first - STEADY, fix = legs.length ? null : kept; let way = null;
      for (;;) {
        const mins = STEADY + schedule(group, first).at(-1).e - first, one = group.length === 1, next = queue[0] ?? null;
        const o = { p, mins, avail: at - t, wind, stack: needs(group), starts, after: next ? Math.max(10, next.at - first - mins) : 45, axis: legs.at(-1)?.crs ?? axis };
        way = (fix && chooseLeg({ ...o, kept: fix })) || chooseLeg({ ...o, mayCut: one });
        if (way) { way.mins = mins - way.cut; break; } if (one) break; queue.unshift(group.pop());
      }
      if (!way) { for (const w of group) info[w.key] = { none: true }; continue; }
      const n = legs.length, t0 = t; for (const [k, nm, kt] of way.way.parts) put(k, nm, kt, nm / kt * 60, n, false);
      if (t < at) { const d = at - t; if (segs.at(-1)?.t0 >= t0) segs.at(-1).t1 += d; t = at; }
      p = way.start; const openAt = t, times = schedule(group, openAt + STEADY), close = Math.min(times.at(-1).e, openAt + way.mins);
      const leg = { crs: way.crs, kt: way.kt, openAt, close, start: way.start, stack: needs(group), times }; legs.push(leg); book(leg, times, close);
      put('S', way.kt * (close - openAt) / 60, way.kt, close - openAt, n, true);
    }
    loiter(t + 300, legs.length);
    return { segs, legs, info };
  }
  /** Where the ship is at `t` on the planned track. */
  function at(segs, t) {
    const i = segs.findIndex(s => t < s.t1), s = segs[i];
    if (!s) { const l = segs.at(-1); return l ? { ...step(step(l.from, l.kind, l.nm), 'S', 10 * (t - l.t1) / 60), kt: 10, seg: null } : null; }
    return { ...step(s.from, s.kind, s.nm * Math.max(0, t - s.t0) / (s.t1 - s.t0)), kt: s.kt, seg: s };
  }
  return { SPOTS, setSouth, plan, at, wod, headings, step, transit, fits, inSea, room, n360, rad };
};
if (typeof module !== 'undefined') module.exports = { makePlanner, SHIP };
