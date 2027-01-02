// What the small net is told, by rounds (the human, 2027-01-02): those that get out at once draw their lines, then they stand on their end positions; then those behind them do the same. Nobody looks for who is in the way.
//   prepOf({ jets, D, R, spots, ends, liftOf, nos, down }) -> the same as tableOf (table.mjs), and rounds
// jets: each with the round it gets out in, as saved with the deck it stands on (rounds.mjs writes it where it is missing).
// End positions are filled from the deepest (their own round); one with none free for its type is off the deck. An arc: every round waits for all of those before it.
// A line past everybody that stands there then, but for who stands on the goal itself.
import { gap } from './route.mjs'; 
export function prepOf({ jets, D, R, spots, ends, liftOf, nos, down, home = true }) {
  const t0 = performance.now(), lines0 = R.count.lines, rounds = []; for (const j of jets) (rounds[j.round - 1] ??= []).push(j); const isOn = (p, j) => p.type === j.type && gap(p, j) < 1.5, isThere = (j) => ends.some(e => isOn(e, j)), isHome = (j) => !liftOf.has(j.id) && isThere(j), rows = new Map(), count = { ways: 0, free: 0, closed: 0, none: 0, either: [] }, kindless = [], gone = [], arcs = [], secs = (l) => Math.ceil(9.9 + 0.497 * l.row.slice(1).reduce((m, p, i) => m + gap(p, l.row[i]), 0)), body = ({ id, type, f, r, h }) => ({ id, type, f, r, h });
  let deck = jets.map(body); const before = [], places = D.places.map(p => ({ ...p })), full = new Set();
  const one = (j, to) => { count.ways += 1; const goal = { ...to, type: j.type }, past = deck.filter(k => k.id !== j.id && !(gap(k, goal) < 24 && R.gapOf(k, goal) < 0.5)), l = R.line(j.type, j, goal, past, true); if (!l || l.isTight) { count.none += 1; return null; } count.free += 1; return { s: secs(l) }; };
  for (const round of rounds) {
    for (const j of round) { const lift = liftOf.get(j.id) ?? null, aside = spots[j.type].map(p => ({ ...p, type: j.type })), to = places.filter(p => !p.lift && p.type === j.type && !isOn(p, j)), kinds = lift ? [['off', lift, D.places.some(p => p.lift === lift && p.type === j.type) && j.type !== down ? aside : to]] : [['across', null, to], ...(isHome(j) ? [['aside', null, aside]] : j.type === down ? nos.map(no => ['on', no, D.seats[no][j.type]]) : nos.filter(no => places.some(p => p.lift === no && p.type === j.type)).map(no => ['last', no, D.seats[no][j.type]]))];
      for (const [act, no, goals] of kinds) { const ways = goals.map(g => one(j, g)).filter(Boolean); rows.set(`${j.id} ${act} ${no}`, ways); if (!ways.length && goals.length) kindless.push(`${j.id} ${act}${no ?? ''}`); if (before.length) arcs.push({ act, no, id: j.id, type: j.type, by: [...before] }); } }
    const its = new Set(round.map(j => j.id)); deck = deck.filter(k => !its.has(k.id));
    for (const j of round) { const p = places.filter(p => p.type === j.type && !full.has(p.key) && !deck.some(k => R.gapOf(k, p) < 0.5)).sort((a, b) => ends[Number(b.key.split(' ')[1]) - 1].round - ends[Number(a.key.split(' ')[1]) - 1].round)[0]; if (p) { full.add(p.key); deck.push(body({ ...p, id: j.id })); } else gone.push(j.id); }
    before.push(...round.filter(j => home || !isThere(j)).map(j => j.id));
  }
  const said = new Map(); for (const a of arcs) { const k = `${a.act} ${a.no} ${a.by}`, x = said.get(k) ?? said.set(k, { act: a.act, no: a.no, movers: [], by: a.by }).get(k); x.movers.push(a.id); }
  const memo = new Map(), T = (g, act, no) => { const k = `${[...g.jets].join()} ${act} ${no}`; if (!memo.has(k)) memo.set(k, Math.min(...[...g.jets].flatMap(id => (rows.get(`${id} ${act === 'back' ? 'off' : act === 'last' && g.type === down ? 'on' : act} ${no}`) ?? []).map(w => w.s)))); return memo.get(k); };
  return { T, rows, arcs: [...said.values()].flatMap(a => (a.act === 'on' ? [a, { ...a, act: 'last' }] : [a])), count, lines: R.count.lines - lines0, ms: performance.now() - t0, rounds: rounds.map(r => r.map(j => j.id)), gone, kindless };
}
