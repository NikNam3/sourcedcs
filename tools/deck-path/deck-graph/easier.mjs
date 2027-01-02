// A simpler net whose best time is never above the real one. Only three changes exist, and none takes away what makes a move possible:
//   drop(route, what, which) -> true: this condition of a tow no longer counts (what: empty | past | lift | shut)   add: { tugs: [..] }   shorten: { tow(route) -> seconds, drive: true (every drive the shortest there is) }
import { jump, best } from './jump.mjs';
export function easier(W, { drop = () => false, add = {}, shorten = {} }) {
  const routes = W.routes.map((r) => ({ ...r, empty: r.empty.filter(k => !drop(r, 'empty', k)), past: Object.fromEntries(Object.entries(r.past).filter(([k]) => !drop(r, 'past', k))), lifts: r.lifts.filter(l => !drop(r, 'lift', l)), tookS: shorten.tow ? Math.min(r.tookS, shorten.tow(r)) : r.tookS }));
  return { ...W, routes, delay: W.delay.map((row, i) => row.map((s, k) => (s && drop(W.routes[i], 'shut', W.routes[k]) ? 0 : s))), tugs: [...W.tugs, ...(add.tugs ?? [])], isNear: Boolean(shorten.drive) };
}
/** The minimum from a chain of simpler nets, the simplest first: each is solved with the minimums of the one before. What lies where, everything ready at once, solved exactly the first time it is asked for. */
export function minimum(W, ...hows) {
  let before = null; const levels = hows.map((how) => { const E = jump(easier(W, how)), known = new Map(), stats = { pictures: 0, decks: 0 }, more = E.first.tugs.length - W.tugs.length, under = before;
    const bare = (s) => ({ ...s, now: 0, n: 0, was: null, did: null, ready: s.ready.map(() => 0), leave: s.leave.map(() => 0), shut: s.shut.map(() => 0), over: s.over.map(() => 0), liftS: s.liftS.map(() => 0), tugs: Array.from({ length: W.tugs.length + more - s.tug.reduce((a, b) => a + b, 0) }, () => [0, 0]) });
    const left = (s) => { const z = bare(s), k = E.tokens(z).k; if (known.has(k)) return known.get(k); const q = best({ ...E, first: z, least: (x) => Math.max(E.least(x), x.now + (under && x !== z ? under(x) : 0), x === z ? 0 : x.now + (known.get(E.tokens(x).k) ?? 0)) }); stats.pictures += 1; stats.decks += q.looked; const v = q.end ? q.endS : Infinity; known.set(k, v); return v; }; before = left; return { E, left, stats }; });
  return { left: before, levels };
}
