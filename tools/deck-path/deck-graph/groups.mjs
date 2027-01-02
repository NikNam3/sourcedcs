// The groups of the small net: jets it need not tell apart lie in one place. A report of the big net takes those it names out of their groups; what is taken out keeps every arc its old group had.
//   groupsOf(D, s0) -> { all: [{ type, lift, jets: Set }], arcs: [{ act, no, movers: Set(jet), from: Set(jet) }], of(id), report({ act, no, movers, by }) }
// Arcs are kept as sets of jets; every such set is always made of whole groups, so a group that is split keeps its arcs by itself.
export function groupsOf(s0, had = null) {
  const all = had?.all ?? [], arcs = had?.arcs ?? [], of = (id) => all.find(g => g.jets.has(id)); if (!had) for (const j of s0.jets) { const lift = s0.on.get(j.id) ?? null, isHome = j.isHome, g = all.find(x => x.type === j.type && x.lift === lift && x.isHome === isHome); if (g) g.jets.add(j.id); else all.push({ type: j.type, lift, isHome, jets: new Set([j.id]) }); }
  /** A part of a group becomes one of its own; it keeps every arc. */
  const split = (its) => { for (const g of [...all]) { const named = [...g.jets].filter(id => its.has(id)); if (named.length && named.length < g.jets.size) { named.forEach(id => g.jets.delete(id)); all.push({ type: g.type, lift: g.lift, isHome: g.isHome, jets: new Set(named) }); } } };
  /** by: the jets in the way of a move, movers: those that wanted to make it. */
  function report({ act, no = null, movers: its, by }) { const from = new Set(by), movers = new Set(its); split(from); split(movers); if (arcs.some(a => a.act === act && a.no === no && [...movers].every(id => a.movers.has(id)) && [...from].every(id => a.from.has(id)))) return { isNew: false }; arcs.push({ act, no, movers, from }); return { isNew: true }; }
  /** The same with two groups as one, which has the arcs of both; null where it would have to wait for itself. */
  function joined(a, b) { if (a.type !== b.type || a.lift !== b.lift || a.isHome !== b.isHome) return null; const x = [...a.jets], y = [...b.jets], has = (s, its) => its.some(id => s.has(id)); if (arcs.some(c => (has(c.from, x) && has(c.movers, y)) || (has(c.from, y) && has(c.movers, x)))) return null; const both = [...x, ...y], wide = (s) => (has(s, both) ? new Set([...s, ...both]) : s); return groupsOf(s0, { all: all.flatMap(g => (g === b ? [] : [{ ...g, jets: new Set(g === a ? both : g.jets) }])), arcs: arcs.map(c => ({ ...c, from: wide(c.from), movers: wide(c.movers) })) }); }
  /** What a group stops and what stops it: two with the same are no two. Arcs to the same move of the same movers are one arc. */
  const sign = (g) => { const id = [...g.jets][0], key = (s) => [...s].sort().join('+'), out = new Set(), by = new Map(); for (const c of arcs) { if (c.from.has(id)) out.add(`${c.act} ${c.no} ${key(c.movers)}`); if (c.movers.has(id)) { const k = `${c.act} ${c.no}`; by.set(k, new Set([...(by.get(k) ?? []), ...c.from])); } } return `${g.type} ${g.lift} ${g.isHome} | ${[...out].sort().join(', ')} | ${[...by].map(([k, s]) => `${k} ${key(s)}`).sort().join(', ')}`; };
  return { all, arcs, of, report, joined, sign };
}
/** Fewer groups: first those with the same arcs, then every two as long as the sum stays as it is. isAsGood(G): whether there is a plan over no later with these groups. */
export function coalesce(G, isAsGood) {
  let same = 0, free = 0, asked = 0; const each = (can) => { for (let isNew = true; isNew;) { isNew = false; pairs: for (const a of G.all) for (const b of G.all) { if (G.all.indexOf(b) <= G.all.indexOf(a) || a.type !== b.type || a.lift !== b.lift) continue; const n = can(a, b); if (n) { G = n; isNew = true; break pairs; } } } };
  each((a, b) => { if (G.sign(a) !== G.sign(b)) return null; const n = G.joined(a, b); if (n) same += 1; return n; }); const no = new Set(); each((a, b) => { const k = `${[...a.jets].join()}|${[...b.jets].join()}`; if (no.has(k)) return null; const n = G.joined(a, b); if (n) { asked += 1; if (isAsGood(n)) { free += 1; return n; } } no.add(k); return null; }); return { G, same, free, asked };
}
