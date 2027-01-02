// The big plan by adding up paths, no search over decks: how many jets go below by each elevator, and what those do that stand on it.
//   trips({ lifts, tugs, below, work }) -> [{ endS, liftS, tugS, share, lifts: [{ no, jets, trips, firstS, tripS, backS, endS, on }] }]   the best first
// lifts [{ no, on: [{ name, isBack, off, back }], from, near }]: who stands on it at the start (off: seconds to a place beside it, back: from there onto it again; isBack: it belongs there at the end), come [s]: who comes onto it at the end from elsewhere
//   from: the shortest way onto it from where the jets begin; near: from where they wait beside it. hook: a tug comes and takes the jet. below: how many go down. work: tug seconds of all tows that have nothing to do with an elevator
export const RIDE = 30, HANGAR = 20; // one way; off or onto it below
const pick = (its) => its.reduce((all, k) => all.flatMap(a => k.map(x => [...a, x])), [[]]), SEATS = 2;
export function trips({ lifts, tugs, below, work = 0, hook }) {
  const one = (l, jets) => pick(l.on.map(o => (jets ? (o.isBack ? ['aside', 'below', 'rides along'] : ['away']) : o.isBack ? ['stays'] : ['away']))).map((on) => {
    const rides = on.filter(x => x === 'rides along').length, seats = SEATS - rides; if (jets && !seats) return null; const trip = RIDE + HANGAR + RIDE, n = jets ? Math.ceil(jets / seats) : 0, isDown = on.includes('below');
    const firstS = n ? (isDown ? trip + l.from : hook + l.from) + trip : 0, tripS = l.near + trip, backS = Math.max(0, ...on.map((x, i) => (x === 'aside' ? l.on[i].back : x === 'below' ? HANGAR : 0)), ...(l.come ?? [])), away = Math.max(0, ...on.map((x, i) => (x === 'away' ? hook + l.on[i].off : 0)));
    const tug = jets * (hook + l.from) + on.reduce((s, x, i) => s + (x === 'aside' ? 2 * hook + l.on[i].off + l.on[i].back : x === 'away' ? hook + l.on[i].off : 0), 0);
    return { no: l.no, jets, trips: n, firstS, tripS, backS, endS: Math.max(away, hook * (!n && backS > 0)) * (n ? 0 : 1) + (n ? firstS + (n - 1) * tripS : 0) + backS, on, tug }; }).filter(Boolean);
  const shares = (k, left) => (k === lifts.length - 1 ? [[left]] : Array.from({ length: left + 1 }, (_, n) => shares(k + 1, left - n).map(r => [n, ...r])).flat()), all = [];
  for (const share of shares(0, below)) for (const its of pick(lifts.map((l, i) => one(l, share[i])))) { const liftS = Math.max(...its.map(x => x.endS)), tugS = Math.ceil((work + its.reduce((s, x) => s + x.tug, 0)) / tugs); all.push({ endS: Math.max(liftS, tugS), liftS, tugS, share, lifts: its }); }
  return all.sort((a, b) => a.endS - b.endS || a.tugS - b.tugS);
}
/** The same numbers off the small net (areas.mjs): every time is the shortest arrow there is. */
export function fromNet(A, tugs) {
  const { M, s0 } = A, P = M.places, arrows = M.chosen.map(c => c.t.key.match(/^(\S+) (.+?)( on a tug)? -> \S+ (.+?)( on a tug)?(?: with .*)?$/)).map((m, i) => m && { who: m[1], from: m[2], to: m[4], isTug: Boolean(m[3]), isOn: !m[3] && Boolean(m[5]), s: Math.min(...M.chosen[i].t.out.filter(([k]) => k.startsWith(`${m[1]} `)).map(o => o[1])) }).filter(Boolean), least = (f) => Math.min(...arrows.filter(f).map(a => a.s)), lie = M.its(s0).map(([p]) => P[p]), jets = lie.filter(k => !/^(free|lift|busy) /.test(k)), nos = [...new Set(P.filter(k => k.startsWith('lift up ')).map(k => k.split(' ')[2]))];
  const hook = least(a => a.isOn && a.from !== 'below'), goes = [...new Set(jets.filter(k => k.endsWith('at its start')).map(k => k.split(' ')[0]))];
  return { tugs, hook, below: jets.filter(k => k.endsWith('at its start')).length, lifts: nos.map(no => ({ no, on: jets.filter(k => k.endsWith(`on lift ${no}`)).map(k => { const who = k.split(' ')[0]; return { name: who, isBack: true, off: least(a => a.who === who && a.isTug && a.from === `on lift ${no}` && a.to === 'parked'), back: least(a => a.who === who && a.isTug && a.from === 'parked' && a.to === `on lift ${no}`) }; }), from: least(a => goes.includes(a.who) && a.isTug && a.from === 'at its start' && a.to === `on lift ${no}`), near: least(a => goes.includes(a.who) && a.isTug && a.from === 'parked' && a.to === `on lift ${no}`) })) };
}
