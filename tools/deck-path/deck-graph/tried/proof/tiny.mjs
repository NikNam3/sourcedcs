// The net of the big moves (areas.mjs) as improve.mjs wants it: the same loop over its critical path finds a good big plan.
//   tinyOf(A) -> { K: { M, s0, kindOf, names }, lifts, alone }
import { earliest } from './timed-net.mjs';
export function tinyOf(A) {
  const { M, s0 } = A, who = (p) => (/^(free|busy) /.test(p) ? null : p.startsWith('lift ') ? `lift ${p.split(' ').at(-1)}` : p.replace(/ (at its start|parked|below|on lift \S+)( on a tug)?$/, '')), names = [...new Set(M.places.map(who).filter(Boolean))], kindOf = new Map(M.places.map((p, i) => [i, names.indexOf(who(p))]).filter(([, i]) => i >= 0)), lifts = names.map((n, i) => i).filter(i => names[i].startsWith('lift ')), table = new Map();
  // all the free seats and tugs there are, when nobody has one
  const most = new Map(), add = (k) => most.set(k, (most.get(k) ?? 0) + 1); for (const [p] of s0.tok) { const k = M.places[p], on = k.match(/ on lift (\S+)/)?.[1]; if (k.startsWith('free ')) add(k); if (on) add(`free seat ${on}`); if (k.endsWith(' on a tug')) add('free tugs'); }
  const alone = (i, p, up) => { const k = `${p} ${up}`; let s = table.get(k); if (s === undefined) { const name = M.places[p], on = name.match(/ on lift (\S+)/)?.[1], e = earliest(M, M.deck(0, [[p, 0], ...up.split(' ').map(l => [Number(l), 0]), ...[...most].flatMap(([f, n]) => Array(n - (f === `free seat ${on}` || (f === 'free tugs' && name.endsWith(' on a tug')) ? 1 : 0)).fill([M.id.get(f), 0]))])); s = e.end ? e.endS : Infinity; table.set(k, s); } return s; };
  // the deck with only the first k jets on it, those on an elevator first: everybody else has to work round them
  const lie = s0.tok.map(([p]) => M.places[p]), jets = lie.filter(k => !/^(free|lift) /.test(k)).sort((a, b) => b.includes(' on lift ') - a.includes(' on lift ')), start = (k) => { const free = new Map(most), on = jets.slice(0, k); for (const j of on) { const l = j.match(/ on lift (\S+)/)?.[1]; if (l) free.set(`free seat ${l}`, free.get(`free seat ${l}`) - 1); if (j.endsWith(' on a tug')) free.set('free tugs', free.get('free tugs') - 1); } return M.first([...lie.filter(q => q.startsWith('lift ')), ...[...free].flatMap(([f, n]) => Array(n).fill(f)), ...on].map(q => [q, 0])); };
  return { K: { M, s0, kindOf, names }, lifts, alone, start, count: jets.length };
}
