// Finds a plan for a deck: which jet goes where, over which elevator, in which order.
//   search(net, { tugs, mayStop, limits })   one search: every jet makes at most one direct trip, those in mayStop may stop once on the way. Goal: done as early as possible
//   solve(net, { tugs, tryAll })   search; then whoever's one stop saves the most gets it, until nobody's does; then polish
//   polish(net, plan, { tugs, mayStop })   takes out pairs of rides of one elevator: kept when the rest still works and is not later
// tugs [{ f, r }]: every tow on deck needs one; each plan carries where its tugs stand and from when they are free, and the one there first gets the jet
// The net says what is possible (petri.mjs). A move starts as soon as the moves it depends on allow, so there is no clock. Nothing here knows a jet, a place or an elevator by name.
export const TIMES = { barOnS: 15, barOffS: 15, towS: (m) => 19.1 + 0.498 * m, driveS: (m) => 0.404 * m, clearS: 25, downS: 30, hangarS: 20, upS: 30 }, LIMITS = { perParent: 12, perLayer: 3000 };
const TRIP = 0, FINAL = 1, BOUND = 2, STOP = 3, far = (a, b) => Math.hypot(a.f - b.f, a.r - b.r);   // trip left · where it stays · on its way below for good · on its way below and back

/** The net makes no move between two spots of the same kind; a jet that starts on a place or a seat may still go to another one. */
export function withTrips(net) {
  const has = new Set(net.moves.map(m => `${m.type} ${m.from} ${m.to}`)), more = [];
  for (const a of net.spots) { const j = a.at && net.start[a.key]; if (!j) continue;
    for (const b of net.spots) { if (b === a || b.is === 'START' || !b.at?.[j.type] || has.has(`${j.type} ${a.key} ${b.key}`)) continue; const into = net.moves.filter(m => m.kind === 'TOW' && m.type === j.type && m.to === b.key && m.from !== 'hangar');
      more.push({ key: `${j.type} ${a.key} > ${b.key}`, kind: 'TOW', type: j.type, from: a.key, to: b.key, lifts: [a, b].filter(s => s.is === 'SEAT').map(s => ({ no: s.lift, state: 'up' })), empty: [...new Set([b.key, ...into.flatMap(m => m.empty)])].filter(k => k !== a.key) }); } }
  return { ...net, moves: [...net.moves, ...more] };
}

/** The net in numbers, for speed. */
function table(net, T) {
  const at = new Map(net.spots.map((s, i) => [s.key, i])), HANGAR = at.get('hangar'), lifts = net.spots.filter(s => s.is === 'LIFT').map(s => s.lift), liftAt = new Map(lifts.map((no, i) => [no, i])), types = [...new Set(net.moves.map(m => m.type).filter(Boolean))], jets = Object.entries(net.start).filter(([, j]) => j?.id).map(([k, j]) => ({ ...j, spot: at.get(k), t: types.indexOf(j.type) }));
  const spots = net.spots.map(s => ({ ...s, lift: s.is === 'SEAT' ? liftAt.get(s.lift) : -1, stray: [] })), want = spots.map(s => types.indexOf(s.is === 'HANGAR' || s.is === 'LIFT' ? '' : net.goal[s.key])), below = types.map(t => net.goal.hangar[t] ?? 0), from = spots.map(() => types.map(() => [])), rides = lifts.map(() => ({}));
  for (const m of net.moves) { const empty = m.empty.map(k => at.get(k)); if (m.kind === 'RIDE') { const l = liftAt.get(m.no); rides[l][m.to] = { key: m.key, lift: l, to: m.to, empty }; for (const i of empty) if (!spots[i].stray.includes(l)) spots[i].stray.push(l); continue; }
    const a = at.get(m.from), b = at.get(m.to), isIn = a === HANGAR || b === HANGAR; from[a][types.indexOf(m.type)].push({ key: m.key, a, b, empty, isIn, lift: isIn ? spots[isIn && a === HANGAR ? b : a].lift : -1, past: Object.entries(m.past ?? {}).map(([k, ts]) => ({ i: at.get(k), ts: ts.map(t => types.indexOf(t)) })), longS: isIn ? T.hangarS : m.tookS ?? T.towS(far(spots[a].at[m.type], spots[b].at[m.type])), route: m.route ?? -1, over: Object.entries(m.overS ?? {}).map(([no, s]) => ({ l: liftAt.get(no), s })) }); }
  return { at, HANGAR, lifts, types, jets, spots, want, below, from, rides, seats: lifts.map((_, l) => spots.flatMap((s, i) => (s.lift === l ? [i] : []))), toGo: below.reduce((a, b) => a + b, 0) };
}

/** The rules of the plan: its start, every next step, and making one. */
function rules(net, { tugs, mayStop = [], times = TIMES, delay = null, post = (p) => p }) {
  const T = times, N = table(net, T), { HANGAR, spots, jets, want, rides, seats } = N, CYCLE = T.downS + T.hangarS + T.upS; let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647), hash = new Map(), code = (k) => { let h = hash.get(k); if (!h) hash.set(k, h = [rnd() * 2 % 4294967296, rnd() % 2097152]); return h; };
  const jetCode = (spot, t, mode, stop) => code(spot * 1000 + t * 100 + mode * 10 + (mode === TRIP && stop ? 1 : 0)), liftCode = (l) => code(-1 - l), sum = (h, plus, minus) => [(h[0] + plus[0] - minus[0] + 8589934592) % 4294967296, (h[1] + plus[1] - minus[1] + 4194304) % 2097152], NONE = [0, 0];
  // the least tow work a jet still has from a spot, and the tug that is there first
  const work = spots.map((_, i) => N.types.map((_, t) => { const its = want[i] === t ? [] : N.from[i][t].filter(m => !m.isIn && (want[m.b] === t || (spots[m.b].lift >= 0 && N.below[t] > 0))); return its.length ? Math.min(...its.map(m => m.longS)) + T.barOnS + T.barOffS : 0; })), workOf = (i, t, mode) => (mode === TRIP ? work[i][t] : 0);
  const tugFor = (s, p, a = post(p)) => s.tugs.map((t, i) => { const driveS = T.driveS(far(t, a)); return { i, driveS, there: t.s + driveS }; }).reduce((b, t) => (t.there < b.there ? t : b));
  // the start: nobody has moved
  const first = { occ: new Int16Array(spots.length).fill(-1), clearS: new Float64Array(spots.length), clearBy: new Int16Array(spots.length).fill(-1), spot: Int16Array.from(jets, j => j.spot), ready: new Float64Array(jets.length), last: new Int16Array(jets.length).fill(-1), mode: new Uint8Array(jets.length), stop: Uint8Array.from(jets, j => (mayStop.includes(j.id) ? 1 : 0)), isDown: N.lifts.map(() => 0), liftS: N.lifts.map(() => 0), liftBy: N.lifts.map(() => -1), bound: N.lifts.map(() => 0), toGo: N.toGo, left: [...N.below], n: 0, endS: 0, sumS: 0, h: NONE, was: null, move: null, tugs: tugs.map(t => ({ f: t.f, r: t.r, s: 0, by: -1 })), tugSum: 0, work: 0, shutS: new Float64Array(delay?.length ?? 0), shutBy: new Int16Array(delay?.length ?? 0).fill(-1), overS: N.lifts.map(() => 0), overBy: N.lifts.map(() => -1), open: want.reduce((a, t) => a + (t >= 0 ? 1 : 0), 0) };
  jets.forEach((j, i) => { first.occ[j.spot] = i; first.h = sum(first.h, jetCode(j.spot, j.t, TRIP, first.stop[i]), NONE); if (want[j.spot] === j.t) first.open -= 1; first.work += workOf(j.spot, j.t, TRIP); });
  /** What a plan takes at least: its end so far, the busiest elevator, the tug work shared out. */
  const least = (endS, isDown, liftS, bound, toGo, tugSum, left) => Math.max(endS, Math.max(0, ...liftS) + restS(isDown, bound, toGo), (tugSum + left) / tugs.length);
  /** Seconds the busiest elevator still needs: those on it, and the rest shared out. */
  const restS = (isDown, bound, toGo) => { const n = [...bound], cost = (l, k) => (isDown[l] ? (bound[l] ? T.hangarS : 0) + T.upS + CYCLE * Math.ceil((k - bound[l]) / seats[l].length) : CYCLE * Math.ceil(k / seats[l].length)); for (let i = 0; i < toGo; i += 1) { let b = 0; for (let l = 1; l < n.length; l += 1) if (cost(l, n[l] + 1) < cost(b, n[b] + 1)) b = l; n[b] += 1; } return n.length ? Math.max(...n.map((k, l) => cost(l, k))) : 0; };
  const isFree = (s, m) => m.empty.every(i => s.occ[i] < 0) && !m.past?.some(p => s.occ[p.i] >= 0 && p.ts.includes(jets[s.occ[p.i]].t));
  /** When a tow can start, and by whom it waits: [move before, seconds after its start, why, spot]. Its start is the bar going on. */
  function waits(s, j, m) { const w = [], A = spots[m.a], B = spots[m.b], on = m.isIn ? 0 : T.barOnS; if (s.last[j] >= 0) w.push([s.last[j], s.ready[j], 'SAME']); for (const i of m.empty) if (s.clearBy[i] >= 0) w.push([s.clearBy[i], s.clearS[i] - on, 'SPOT', i]);
    for (const p of m.past) if (s.clearBy[p.i] >= 0) w.push([s.clearBy[p.i], s.clearS[p.i] - on, 'SPOT', p.i]); if (m.route >= 0 && s.shutBy[m.route] >= 0) w.push([s.shutBy[m.route], s.shutS[m.route] - on, 'ROUTE']);
    for (const l of new Set([A.lift, B.lift, ...B.stray, ...m.over.map(x => x.l)])) if (l >= 0 && s.liftBy[l] >= 0) w.push([s.liftBy[l], s.liftS[l] - (A.lift === l ? 0 : on), 'LIFT', l]); return w; }
  function rideWaits(s, r) { const w = []; if (s.overBy[r.lift] >= 0) w.push([s.overBy[r.lift], s.overS[r.lift], 'OVER', r.lift]); if (s.liftBy[r.lift] >= 0) w.push([s.liftBy[r.lift], s.liftS[r.lift], 'LIFT', r.lift]); for (const i of [...seats[r.lift], ...r.empty]) { const j = s.occ[i]; if (j >= 0 && s.last[j] >= 0) w.push([s.last[j], s.ready[j], 'ON', i]); if (s.clearBy[i] >= 0) w.push([s.clearBy[i], s.clearS[i], 'OFF', i]); } return w; }
  const startOf = (w) => w.reduce((a, x) => Math.max(a, x[1]), 0);
  /** Every next step: a tow with what the jet has in mind (mode), or a ride. */
  function next(s) {
    const out = [], tow = (j, m, mode, stop) => { const w = waits(s, j, m), tug = m.isIn ? null : tugFor(s, spots[m.a].at[N.types[jets[j].t]]); if (tug) w.push([s.tugs[tug.i].by, tug.there, 'TUG', tug.i]); const at = startOf(w), endS = at + m.longS + (m.isIn ? 0 : T.barOnS + T.barOffS), J = jets[j], isBelow = mode === BOUND && m.b !== HANGAR, l = spots[m.b].lift, l0 = spots[m.a].lift; const bound = [...s.bound]; let toGo = s.toGo;
      if ((mode === BOUND || mode === STOP) && m.b !== HANGAR) { bound[l] += 1; if (mode === BOUND) toGo -= 1; } else if (m.b === HANGAR) { if (s.mode[j] === BOUND || s.mode[j] === STOP) bound[l0] -= 1; else if (mode === FINAL) toGo -= 1; if (mode === TRIP) toGo += 1; } else if (m.a === HANGAR) toGo -= 1;
      const tugSum = tug ? s.tugSum + endS - s.tugs[tug.i].s : s.tugSum, left = s.work - workOf(m.a, J.t, s.mode[j]) + workOf(m.b, J.t, mode);
      out.push({ s, j, m, mode, stop, w, at, endS, tug, tugSum, left, bound, toGo, isBelow, h: sum(s.h, jetCode(m.b, J.t, mode, stop), jetCode(m.a, J.t, s.mode[j], s.stop[j])), f: least(Math.max(s.endS, endS), s.isDown, s.liftS, bound, toGo, tugSum, left), sumS: s.sumS + endS }); };
    for (let j = 0; j < jets.length; j += 1) { const mode = s.mode[j], stop = s.stop[j], t = jets[j].t; if (mode === FINAL) continue; for (const m of N.from[s.spot[j]][t]) { const B = spots[m.b]; if (m.isIn ? !s.isDown[m.lift] : (spots[m.a].lift >= 0 && s.isDown[spots[m.a].lift]) || (B.lift >= 0 && s.isDown[B.lift]) || m.over.some(x => s.isDown[x.l])) continue; if (!isFree(s, m)) continue;
      if (m.b === HANGAR) { if (mode === BOUND) tow(j, m, FINAL, 0); else if (mode === STOP) tow(j, m, TRIP, 0); else { if (s.left[t] > 0) tow(j, m, FINAL, 0); if (stop) tow(j, m, TRIP, 0); } continue; }
      if (mode !== TRIP) continue; if (want[m.b] === t) tow(j, m, FINAL, 0); if (m.a === HANGAR) { tow(j, m, TRIP, 0); continue; }
      if (B.lift >= 0) { if (s.left[t] > 0) tow(j, m, BOUND, 0); if (stop) tow(j, m, STOP, 0); } if (B.is === 'STANDBY' && stop) tow(j, m, TRIP, 0); } }
    const isBack = jets.some((_, j) => s.spot[j] === HANGAR && s.mode[j] === TRIP);
    N.lifts.forEach((_, l) => { const r = rides[l][s.isDown[l] ? 'up' : 'down']; if (!isFree(s, r)) return; if (!s.isDown[l] && !isBack && !seats[l].some(i => { const j = s.occ[i]; return j >= 0 && (s.mode[j] === BOUND || s.mode[j] === STOP || (s.mode[j] === TRIP && (s.stop[j] || s.left[jets[j].t] > 0))); })) return;
      const w = rideWaits(s, r), at = startOf(w), endS = at + (s.isDown[l] ? T.upS : T.downS), isDown = [...s.isDown]; isDown[l] = 1 - isDown[l]; out.push({ s, j: -1, m: r, w, at, endS, isDown, h: isDown[l] ? sum(s.h, liftCode(l), NONE) : sum(s.h, NONE, liftCode(l)), f: least(Math.max(s.endS, endS), isDown, s.liftS.with(l, endS), s.bound, s.toGo, s.tugSum, s.work), sumS: s.sumS + endS }); });
    return out;
  }
  function make(c) { const { s, j, m } = c, n = { ...s, n: s.n + 1, endS: Math.max(s.endS, c.endS), sumS: c.sumS, h: c.h, was: s, move: c }; if (j < 0) { n.isDown = c.isDown; n.liftS = s.liftS.with(m.lift, c.endS); n.liftBy = s.liftBy.with(m.lift, s.n); return n; }
    for (const k of ['occ', 'clearS', 'clearBy', 'spot', 'ready', 'last', 'mode', 'stop']) n[k] = s[k].slice(); const t = jets[j].t; if (m.a !== HANGAR) { n.occ[m.a] = -1; n.clearS[m.a] = c.at + (m.isIn ? m.longS : T.barOnS + T.clearS); n.clearBy[m.a] = s.n; if (want[m.a] === t) n.open += 1; } if (m.b !== HANGAR) { n.occ[m.b] = j; if (want[m.b] === t) n.open -= 1; }
    n.spot[j] = m.b; n.ready[j] = c.endS; n.last[j] = s.n; n.mode[j] = c.mode; n.stop[j] = c.stop; n.bound = c.bound; n.toGo = c.toGo; n.tugSum = c.tugSum; n.work = c.left; if (m.route >= 0) { const go = c.at + T.barOnS; n.shutS = s.shutS.slice(); n.shutBy = s.shutBy.slice(); delay[m.route].forEach((x, i) => { if (x > 0 && go + x > n.shutS[i]) { n.shutS[i] = go + x; n.shutBy[i] = s.n; } }); for (const x of m.over) if (go + x.s > n.overS[x.l]) { n.overS = n.overS.with(x.l, go + x.s); n.overBy = n.overBy.with(x.l, s.n); } } if (c.tug) { const p = post(spots[m.b].at[N.types[t]]); n.tugs = s.tugs.with(c.tug.i, { f: p.f, r: p.r, s: c.endS, by: s.n }); } if ((c.mode === BOUND && s.mode[j] === TRIP) || (m.b === HANGAR && c.mode === FINAL && s.mode[j] === TRIP)) n.left = s.left.with(t, s.left[t] - 1); return n; }
  const isDone = (s) => s.open === 0 && s.toGo === 0 && s.bound.every(b => !b) && s.isDown.every(d => !d), key = (h) => h[0] * 2097152 + h[1], better = (a, b) => a.f - b.f || a.sumS - b.sumS;
  return { N, T, first, next, make, isDone, key, better };
}

export function search(net, { limits = LIMITS, ...o }) {
  const t0 = performance.now(), { N, T, first, next, make, isDone, key, better } = rules(net, o);
  const seen = new Map(); let layer = [first], best = null, looked = 0, tried = 0, layers = 0, widest = 1;
  while (layer.length) { const pool = new Map(); for (const s of layer) { const all = next(s); tried += all.length; all.sort(better); let k = 0; for (const c of all) { if (k >= limits.perParent) break; const q = key(c.h), old = seen.get(q); if (old && better(old, c) <= 0) continue; k += 1; if (!old) looked += 1; seen.set(q, { f: c.f, sumS: c.sumS }); pool.set(q, c); } }
    layer = []; for (const c of [...pool.values()].sort(better).slice(0, limits.perLayer)) { const n = make(c); if (isDone(n)) { if (!best || n.endS < best.endS || (n.endS === best.endS && n.sumS < best.sumS)) best = n; } else layer.push(n); } layers += 1; widest = Math.max(widest, layer.length); }
  return { plan: best && planOf(best, net, N, T), looked, tried, layers, widest, ms: performance.now() - t0 };
}

export function polish(net, plan, o) {
  const { N, T, first, next, make, isDone } = rules(net, o), play = (steps) => { let s = first; for (const n of steps) { const c = next(s).find(x => x.m.key === n.move && (x.j < 0 || (N.jets[x.j].id === n.id && x.mode === n.mode && x.stop === n.stop))); if (!c) return null; s = make(c); } return isDone(s) ? s : null; };
  let now = plan, i = 0; while (i < now.nodes.length) { const a = now.nodes[i], k = a.kind === 'RIDE' ? now.nodes.findIndex((n, x) => x > i && n.kind === 'RIDE' && n.no === a.no) : -1, s = k > 0 && play(now.nodes.filter((_, x) => x !== i && x !== k)); if (s && s.endS <= now.endS + 1e-6) now = planOf(s, net, N, T); else i += 1; }
  return now;
}

/** The plan as moves with times and arrows, its critical path and how long each move could wait. */
function planOf(end, net, N, T) {
  const line = []; for (let s = end; s.was; s = s.was) line.unshift(s.move); const { jets, spots } = N, name = (c) => (c.j < 0 ? 'RIDE' : c.m.b === N.HANGAR ? 'BELOW' : c.m.a === N.HANGAR ? 'UP' : c.mode === FINAL ? 'PLACE' : spots[c.m.b].lift >= 0 ? 'SEAT' : 'STANDBY');
  const nodes = line.map((c, i) => ({ key: `m${i}`, move: c.m.key, route: c.m.route ?? -1, mode: c.mode, stop: c.stop, kind: name(c), id: c.j < 0 ? null : jets[c.j].id, type: c.j < 0 ? null : jets[c.j].type, no: c.j < 0 ? N.lifts[c.m.lift] : null, to: c.j < 0 ? c.m.to : spots[c.m.b].key, from: c.j < 0 ? null : spots[c.m.a].key, lift: c.j < 0 ? null : N.lifts[Math.max(spots[c.m.a].lift, spots[c.m.b].lift)] ?? null, isStop: c.j >= 0 && (c.mode === STOP || (c.mode === TRIP && c.m.a !== N.HANGAR)), startS: c.at, endS: c.endS, rollS: c.j < 0 || c.m.isIn ? c.at : c.at + T.barOnS, rollEndS: c.j < 0 || c.m.isIn ? c.endS : c.endS - T.barOffS, tug: c.tug ? c.tug.i + 1 : null, driveS: c.tug?.driveS ?? 0 }));
  const edges = line.flatMap((c, i) => c.w.filter(([a]) => a >= 0).map(([a, at, why, spot]) => ({ a: `m${a}`, b: `m${i}`, lag: at - nodes[a].startS, why, spot: why === 'TUG' ? spot + 1 : why === 'LIFT' ? N.lifts[spot] : spot === undefined ? null : spots[spot].key }))), endS = end.endS, late = Object.fromEntries(nodes.map(n => [n.key, endS - (n.endS - n.startS)])); for (let i = nodes.length - 1; i >= 0; i -= 1) for (const e of edges) if (e.b === `m${i}`) late[e.a] = Math.min(late[e.a], late[e.b] - e.lag);
  const path = []; let n = nodes.find(x => x.endS === endS); while (n) { path.unshift(n.key); const e = edges.find(x => x.b === n.key && n.startS > 0 && Math.abs(nodes.find(y => y.key === x.a).startS + x.lag - n.startS) < 0.01); n = e && nodes.find(y => y.key === e.a); } return { nodes, edges, late, path, endS };
}

/** tryAll(list of { mayStop }) answers the searches in the same order, so they can run side by side. */
export async function solve(net, { tryAll, ...o }) {
  const ids = Object.values(net.start).filter(j => j?.id).map(j => j.id), endS = (r) => r.plan?.endS ?? Infinity; let [now] = await tryAll([{ mayStop: [] }]), mayStop = []; const rounds = [{ mayStop, endS: now.plan?.endS ?? null, looked: now.looked, ms: now.ms }];
  for (;;) { const t = performance.now(), its = ids.filter(id => !mayStop.includes(id)), all = await tryAll(its.map(id => ({ mayStop: [...mayStop, id] }))), i = all.reduce((b, r, k) => (endS(r) < endS(all[b]) ? k : b), 0); if (endS(all[i]) >= endS(now)) return { plan: now.plan && polish(net, now.plan, { ...o, mayStop }), rounds, before: now.plan }; now = all[i]; mayStop = [...mayStop, its[i]]; rounds.push({ mayStop, picked: its[i], endS: endS(now), looked: all.reduce((n, r) => n + r.looked, 0), ms: performance.now() - t }); }
}
