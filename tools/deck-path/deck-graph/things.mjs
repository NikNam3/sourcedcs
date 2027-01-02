// What a Petri net is made of, worked out from its arrows alone.
//   sumsOf(N) -> [{ places: Map(place -> weight), n }]: every smallest sum of tokens that no transition changes (Farkas), and what it is at the start
//   thingsOf(N) -> { singles: [[place]], stocks: [{ own: [place], all: [place] }], clocks: [place], alike: [[single, ...]] }
// A sum that is 1 is one thing that is always somewhere. A larger sum, or one that shares places with several others, is a stock of alike tokens; its own places are those of no single thing. A place in no sum is a clock.
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
export function sumsOf(N) {
  const cols = new Map(); for (const t of N.T) { const c = new Map(); for (const k of t.in) c.set(k, (c.get(k) ?? 0) - 1); for (const [k] of t.out) c.set(k, (c.get(k) ?? 0) + 1); const its = [...c].filter(x => x[1]).sort(); if (its.length) cols.set(JSON.stringify(its), its); }
  // a row: a sum of places so far, and by how much every transition still changes it; `up`, `down`: which rows a transition adds to and takes from
  const left = [...cols.values()], up = left.map(() => new Set()), down = left.map(() => new Set()), all = new Set(), change = new Map(); left.forEach((c, i) => c.forEach(([k, x]) => { if (!change.has(k)) change.set(k, new Map()); change.get(k).set(i, x); })); const put = (o) => { all.add(o); for (const [i, x] of o.by) (x > 0 ? up : down)[i].add(o); }, drop = (o) => { all.delete(o); for (const [i, x] of o.by) (x > 0 ? up : down)[i].delete(o); }, inside = (x, y) => { if (x.size > y.size) return false; for (const k of x.keys()) if (!y.has(k)) return false; return true; };
  for (const p of new Set([...N.P, ...N.T.flatMap(t => [...t.in, ...t.out.map(o => o[0])])])) put({ r: new Map([[p, 1]]), by: change.get(p) ?? new Map() });
  const open = new Set(left.keys()); while (open.size) { let b = -1, m = Infinity; for (const i of open) { const p = up[i].size, q = down[i].size; if (!p && !q) { open.delete(i); continue; } if (p * q - p - q < m) { m = p * q - p - q; b = i; } } if (b < 0) break; open.delete(b); const pos = [...up[b]], neg = [...down[b]], fresh = []; for (const o of [...pos, ...neg]) drop(o);
    for (const a of pos) for (const z of neg) { const x = -z.by.get(b), y = a.by.get(b), mix = (A, B) => { const r = new Map(); for (const [k, v] of A) r.set(k, v * x); for (const [k, v] of B) { const n = (r.get(k) ?? 0) + v * y; if (n) r.set(k, n); else r.delete(k); } return r; }, r = mix(a.r, z.r), by = mix(a.by, z.by); let g = 0; for (const v of r.values()) g = gcd(g, v); if (g > 1) { for (const [k, v] of r) r.set(k, v / g); for (const [k, v] of by) by.set(k, v / g); } fresh.push({ r, by }); }
    for (const o of fresh) { let is = true; for (const q of all) if (inside(q.r, o.r)) { is = false; break; } if (!is) continue; for (const q of [...all]) if (inside(o.r, q.r)) drop(q); put(o); } }
  const rows = [...all].map(o => o.r);
  return rows.map(r => ({ places: r, n: [...r].reduce((s, [k, x]) => s + x * (N.M0[k] ?? 0), 0) })).filter(s => s.n > 0);
}
export function thingsOf(N) {
  const sums = sumsOf(N), shares = (s) => sums.filter(o => o !== s && [...o.places.keys()].some(k => s.places.has(k))).length, isStock = (s) => s.n > 1 || shares(s) > 1, singles = sums.filter(s => !isStock(s)).map(s => [...s.places.keys()].sort()), inOne = new Set(singles.flat()), stocks = sums.filter(isStock).map(s => ({ n: s.n, all: [...s.places.keys()], own: [...s.places.keys()].filter(k => !inOne.has(k)) })), known = new Set(sums.flatMap(s => [...s.places.keys()])), clocks = N.P.filter(k => !known.has(k));
  // two things are alike when changing them over leaves every arrow as it was; their places are paired by their names without the word in which the two differ
  const say = (f) => N.T.map(t => JSON.stringify([t.in.map(f).sort(), t.out.map(([k, s]) => [f(k), s]).sort(), t.stop.map(f).sort()])).sort().join('\n'), same = say(k => k), alike = [], head = (x) => x[0].split(' ')[0]; singles.forEach((x, i) => { for (const g of alike) { const y = singles[g[0]], a = head(x), b = head(y), m = new Map(); for (const k of x) m.set(k, k.replace(a, b)); for (const k of y) m.set(k, k.replace(b, a)); if (x.length === y.length && x.every(k => y.includes(m.get(k))) && say(k => m.get(k) ?? k) === same) { g.push(i); return; } } alike.push([i]); });
  return { singles, stocks, clocks, alike };
}
