// The net of the big moves (areas.mjs) as improve.mjs wants it, to plan it jet by jet.
//   tinyOf(A, sorted) -> { K: { M, s0, kindOf, names }, lifts, start(k), only(k), count }
export function tinyOf(A, sorted = (jets) => jets) {
  const { M, s0 } = A, who = (p) => (/^(free|busy) /.test(p) ? null : p.startsWith('lift ') ? `lift ${p.split(' ').at(-1)}` : p.replace(/ (at its start|parked|below|on lift \S+)( on a tug)?$/, '')), names = [...new Set(M.places.map(who).filter(Boolean))], kindOf = new Map(M.places.map((p, i) => [i, names.indexOf(who(p))]).filter(([, i]) => i >= 0)), lifts = names.map((n, i) => i).filter(i => names[i].startsWith('lift '));
  // all the free seats and tugs there are, when nobody has one
  const most = new Map(), add = (k) => most.set(k, (most.get(k) ?? 0) + 1); for (const [p] of s0.tok) { const k = M.places[p], on = k.match(/ on lift (\S+)/)?.[1]; if (k.startsWith('free ')) add(k); if (on) add(`free seat ${on}`); if (k.endsWith(' on a tug')) add('free tugs'); }
  // the deck with only the first k jets on it, in any order (sorted)
  const lie = s0.tok.map(([p]) => M.places[p]), jets = sorted(lie.filter(k => !/^(free|lift) /.test(k))), deck = (on) => { const free = new Map(most); for (const j of on) { const l = j.match(/ on lift (\S+)/)?.[1]; if (l) free.set(`free seat ${l}`, free.get(`free seat ${l}`) - 1); if (j.endsWith(' on a tug')) free.set('free tugs', free.get('free tugs') - 1); } return M.first([...lie.filter(q => q.startsWith('lift ')), ...[...free].flatMap(([f, n]) => Array(n).fill(f)), ...on].map(q => [q, 0])); }, start = (k) => deck(jets.slice(0, k)), only = (k) => deck([jets[k - 1]]);
  return { K: { M, s0, kindOf, names }, lifts, start, only, count: jets.length };
}
