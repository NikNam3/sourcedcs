// A place a token leaves by itself is not needed: the token is put where it comes to rest at once, ready that much later.
//   fuse(N) -> the same net without them
// A token on its way stops what the place it goes to stops. What the way stops beyond that gets one clock that runs until it is there. Where the way stops less than the place, it is left as it is.
export function fuse(N) {
  const auto = new Map(N.T.filter(t => t.isAuto).map(t => [t.in[0], t])), stops = new Map(); N.T.forEach((t, i) => t.stop.forEach(k => { if (!stops.has(k)) stops.set(k, new Set()); stops.get(k).add(i); })); const S = (k) => stops.get(k) ?? new Set(), gone = new Map();
  /** Where a token on p comes to rest and after how long; the places it passes. */
  const ends = (p) => { const t = auto.get(p); if (!t || !t.out.length) return { rest: [[p, 0]], by: [] }; const q = t.out.map(([k, s]) => { const e = ends(k); return { rest: e.rest.map(([x, a]) => [x, a + s]), by: e.by }; }); return { rest: q.flatMap(x => x.rest), by: [p, ...q.flatMap(x => x.by)] }; };
  const more = N.T.map(() => new Set()); for (const p of auto.keys()) { const e = ends(p); if (!e.by.length) continue; const all = new Set(e.by.flatMap(k => [...S(k)])), rest = new Set(e.rest.flatMap(([k]) => [...S(k)])); if (e.by.some(k => [...rest].some(i => !S(k).has(i)) || [...all].some(i => !S(k).has(i))) || [...stops.keys()].length === 0) continue; const extra = [...all].filter(i => !rest.has(i)), clock = extra.length ? `coming ${e.rest[0][0]}` : null; for (const i of extra) more[i].add(clock); gone.set(p, { rest: e.rest, clock, until: Math.max(...e.rest.map(x => x[1])) }); }
  for (const p of gone.keys()) for (const t of auto.values()) if (!gone.has(t.in[0]) && t.out.some(([k]) => k === p)) throw new Error(`half a way through ${p}`);
  const T = N.T.flatMap((t, i) => { if (t.isAuto && gone.has(t.in[0])) return []; const out = t.out.flatMap(([k, s]) => { const g = gone.get(k); return g ? [...g.rest.map(([q, a]) => [q, s + a]), ...(g.clock ? [[g.clock, s + g.until]] : [])] : [[k, s]]; }); return [{ ...t, out, stop: [...new Set([...t.stop.filter(k => !gone.has(k)), ...more[i]])] }]; }), clocks = [...new Set([...gone.values()].map(g => g.clock).filter(Boolean))];
  return clocksOf({ ...N, P: [...N.P.filter(k => !gone.has(k)), ...clocks], T: [...T, ...clocks.map(k => ({ key: `auto ${k}`, in: [k], out: [], stop: [], isAuto: true }))] });
}
/** Clocks that stop the same moves are one clock, which runs as long as the longest; a clock that stops nothing is none. */
function clocksOf(N) {
  const at = new Map(N.T.filter(t => t.isAuto && !t.out.length).map(t => [t.in[0], []])), by = new Map(), to = new Map(); N.T.forEach((t, i) => t.stop.forEach(k => at.get(k)?.push(i))); for (const [k, its] of at) { const key = its.join(); if (!its.length) to.set(k, null); else { if (!by.has(key)) by.set(key, k); to.set(k, by.get(key)); } } const f = (k) => (to.has(k) ? to.get(k) : k);
  const T = N.T.filter(t => !t.isAuto || t.out.length || f(t.in[0]) === t.in[0]).map(t => { const m = new Map(); for (const [k, s] of t.out) { const q = f(k); if (q !== null) m.set(q, Math.max(m.get(q) ?? 0, s)); } return { ...t, out: [...m], stop: [...new Set(t.stop.map(f))] }; }); return { ...N, P: N.P.filter(k => f(k) === k), T };
}
