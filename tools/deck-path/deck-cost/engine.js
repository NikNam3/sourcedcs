// The time of a whole respot, worked out in a millisecond: tugs, elevators and what has to wait for what. Jets do not get in each other's way here.
// plan(deck, goals, o)   { endS, tasks, rides, needs, uses } or { impossible }
//   deck   { jets: [{ id, type, f, r, h, over }], places: [{ no, type, f, r, h, after, over }] } · goals { id: place number, or null: below }
//   o      { tugs, rideS, hookS, letGoS, towS, perM, free: [elevators], order: TIME | NEAR | LIST, list: [keys], isAlone, isEarly, counts: { lifts, chain } }
const STEP = 5, DRIVE = 0.404, gapOf = (a, b) => Math.hypot(a.f - b.f, a.r - b.r), turnOf = (a, b) => Math.abs(((b - a) % 360 + 540) % 360 - 180);
const isSame = (j, p) => gapOf(j, p) < 1.6 && turnOf(j.h, p.h) < 9;
const CENTRE = { 1: [28.5, 28], 2: [-39, 28], 3: [-107, 28], 4: [-104, -28] };

function once(deck, goals, o, uses) {
  const towS = (m) => o.towS + o.perM * m, tasks = [], lifts = Object.fromEntries(uses.map(no => [no, { no, on: [], next: [], awayUntil: 0, isAlone: false, rides: [] }])), at = {}, gone = new Set();
  const below = deck.jets.filter(j => goals[j.id] === null); let riders = 0;
  if (below.length && !uses.length) return { impossible: true };
  for (const j of deck.jets) {
    const p = goals[j.id] === null ? null : deck.places[goals[j.id]]; at[j.id] = j;
    if (!p) { if (j.over && lifts[j.over] && lifts[j.over].on.length < 2) { lifts[j.over].on.push({ jet: j, state: 'THERE', freeS: 0, isRider: true }); riders += 1; } else tasks.push({ key: j.id, jet: j, kind: 'DOWN' }); continue; }
    if (!isSame(j, p)) tasks.push({ key: j.id, jet: j, kind: 'PLACE', place: p });
    else if (below.length && j.over && lifts[j.over]) { const s = Math.sign(j.r), spot = { f: j.f + (gone.size % 2 ? 9 : -9) , r: j.r - s * 26, h: j.h }; gone.add(j.id); tasks.push({ key: `${j.id}:off`, jet: j, kind: 'OFF', to: spot }, { key: j.id, jet: j, kind: 'PLACE', place: p, isBack: true }); }
  }
  for (const t of tasks) { t.state = 'WAITS'; t.before = tasks.filter(x => x !== t && t.place && ((x.place && t.place.after?.includes(x.place.no)) || (x.jet !== t.jet && x.kind !== 'OFF' && gapOf(x.jet, t.place) < 7.5) || (x.kind === 'OFF' && x.jet === t.jet))); }
  // who waits for each other goes one after the other as listed
  const deep = new Map(), chain = (t, seen = []) => { if (deep.has(t)) return deep.get(t); if (seen.includes(t)) return 0; const own = towS(gapOf(t.jet, t.place ?? t.to ?? t.jet)) + o.hookS + o.letGoS, v = Math.max(own, ...tasks.filter(x => x.before.includes(t)).map(x => o.hookS + 15 + chain(x, [...seen, t]))); // the next one is called as soon as this one rolls
    deep.set(t, v); return v; };
  for (const t of tasks) t.chainS = chain(t);
  const rideAll = o.rideS + o.letGoS + 25, down = () => tasks.filter(t => t.kind === 'DOWN' && t.state === 'WAITS').length, refill = tasks.some(t => t.place && lifts[t.place.over]) ? o.rideS + towS(60) + o.hookS + o.letGoS : 0;
  const ridesLeft = () => Math.ceil((down() + Object.values(lifts).reduce((n, l) => n + l.on.length + l.next.length, 0)) / 2) / Math.max(1, uses.length);
  const stands = (no, but) => tasks.some(t => t.jet.over === no && t !== but && t.state === 'WAITS' && (t.kind === 'OFF' || (t.kind === 'PLACE' && !t.isBack)));
  const tugs = Array.from({ length: o.tugs }, (_, i) => ({ no: i + 1, at: { f: -34 + i * 5, r: 19 }, freeS: 0 }));
  const isLiftDone = (no) => !down() && !tasks.some(t => t.kind === 'DOWN' && t.lift === no && t.state !== 'DONE') && !lifts[no].on.length && !lifts[no].next.length;
  let endS = 0, now = 0;
  const slotOf = (t) => {
    let best = null; for (const l of Object.values(lifts)) {
      if (stands(l.no, t)) continue; const cap = l.isAlone ? 1 : 2, isFull = l.on.length >= cap; if (isFull && !(o.isEarly && l.next.length < 2 && l.on.every(x => x.state !== 'CALLED'))) continue; if (!o.isEarly && l.awayUntil > now + o.hookS + 60) continue;
      const m = gapOf(t.jet, { f: CENTRE[l.no][0], r: CENTRE[l.no][1] }) + (isFull ? 160 : 0) + Math.max(0, l.awayUntil - now); if (!best || m < best.m) best = { l, isNext: isFull, m };
    } return best;
  };
  const canCall = (t) => { if (t.kind === 'OFF') return {}; if (t.kind === 'DOWN') return slotOf(t); if (t.before.some(x => x.state === 'WAITS' || x.state === 'CALLED')) return null; if (lifts[t.place.over] && below.length && (!isLiftDone(t.place.over) || lifts[t.place.over].awayUntil > now + 45)) return null; return {}; };
  const worth = (t) => { if (o.order === 'NEAR') return 0; if (t.kind !== 'PLACE' || (t.jet.over && lifts[t.jet.over] && below.length && !t.isBack)) return o.counts.lifts ? ridesLeft() * rideAll + refill + (t.kind === 'DOWN' ? 0 : 60) : t.chainS; return o.counts.chain ? t.chainS : 0; };
  for (; now < 5400; now += STEP) {
    for (const t of tasks) if (t.state === 'ROLLS' && t.thereS <= now) { t.state = 'DONE'; if (t.kind === 'DOWN') { const x = lifts[t.lift].on.find(q => q.task === t); x.state = 'THERE'; x.freeS = t.freeS; } }
    for (const l of Object.values(lifts)) if (l.on.length && l.awayUntil <= now && l.on.every(x => x.state === 'THERE' && x.freeS <= now) && !stands(l.no) && (l.on.length === 2 || l.isAlone || !down() || l.on[0].isRider || now > l.on[0].freeS + 60)) {
      for (const x of l.on) { x.jet.belowS = now; if (x.task) x.task.belowS = now; } l.rides.push({ s: now, ids: l.on.map(x => x.jet.id) }); endS = Math.max(endS, now + 20); l.on = l.next; l.next = []; l.isAlone = false; l.awayUntil = now + o.rideS;
    }
    for (const t of tasks) if (t.state === 'CALLED' && t.hookedS <= now) {
      if (t.kind === 'DOWN') { const l = lifts[t.lift]; if (!l.on.some(x => x.task === t) || now + t.longS < l.awayUntil + 5) continue; const x = l.on.find(q => q.task === t); if (l.on.some(q => q !== x && q.task?.goS > now - 10)) continue; x.state = 'ROLLS'; }
      if (t.kind === 'PLACE' && lifts[t.place.over] && now + t.longS < lifts[t.place.over].awayUntil + 5) continue;
      t.state = 'ROLLS'; t.goS = now; t.thereS = now + t.longS; t.freeS = t.thereS + o.letGoS; const g = tugs[t.tug - 1]; g.at = t.to; g.freeS = t.freeS; at[t.jet.id] = t.to; endS = Math.max(endS, t.freeS);
    }
    const free = tugs.filter(g => g.freeS <= now); let open = tasks.filter(t => t.state === 'WAITS');
    if (!open.length && !tasks.some(t => t.state !== 'DONE') && !Object.values(lifts).some(l => l.on.length || l.next.length)) break;
    // two that wait for each other's place: one of them stands aside first
    if (open.length && !tasks.some(t => t.state === 'CALLED' || t.state === 'ROLLS') && !Object.values(lifts).some(l => l.on.length || l.awayUntil > now) && !open.some(t => canCall(t))) {
      const t = open.find(x => x.place && !x.isAside && open.some(y => y.before.includes(x) && gapOf(x.jet, y.place) < 7.5)); if (!t) break; t.isAside = true;
      const off = { key: `${t.key}:off`, jet: t.jet, kind: 'OFF', state: 'WAITS', before: [], chainS: t.chainS + 60, to: { f: t.jet.f, r: t.jet.r - Math.sign(t.jet.r) * 26, h: t.jet.h } }; for (const y of tasks) if (y.before.includes(t) && gapOf(t.jet, y.place) < 7.5 && !(y.place && t.place.no !== undefined && y.place.after?.includes(t.place.no))) y.before = y.before.map(z => (z === t ? off : z)); t.before = [...t.before, off]; tasks.push(off); open.push(off);
    }
    while (free.length && open.length) {
      const can = open.map(t => ({ t, c: canCall(t) })).filter(x => x.c); if (!can.length) break; let pick = null;
      if (o.order === 'LIST') { const no = (t) => { const i = o.list.indexOf(t.key); return i < 0 ? 999 : i; }, x = can.sort((a, b) => no(a.t) - no(b.t))[0], g = free.sort((a, b) => gapOf(a.at, at[x.t.jet.id]) - gapOf(b.at, at[x.t.jet.id]))[0]; pick = { ...x, g }; }
      else for (const x of can) for (const g of free) { const v = worth(x.t) - gapOf(g.at, at[x.t.jet.id]) * DRIVE * (o.order === 'NEAR' ? 1 : 1.2); if (!pick || v > pick.v) pick = { ...x, g, v }; }
      const { t, c, g } = pick, from = at[t.jet.id]; t.from = { f: from.f, r: from.r, h: from.h ?? t.jet.h }; t.tug = g.no; t.callS = now; t.hookedS = now + gapOf(g.at, from) * DRIVE + o.hookS; t.state = 'CALLED'; g.freeS = Infinity; free.splice(free.indexOf(g), 1); open = open.filter(x => x !== t);
      if (t.kind === 'DOWN') { const { l, isNext } = c, its = isNext ? l.next : l.on; if (!isNext && !l.on.length && o.isAlone) l.isAlone = (down() + 1 + Object.values(lifts).reduce((n, x) => n + x.on.length + x.next.length, 0)) % 2 === 1 && !Object.values(lifts).some(x => x !== l && x.on.length === 1); its.push({ jet: t.jet, task: t, state: 'CALLED' }); t.lift = l.no; const [f, r] = CENTRE[l.no]; t.to = { f: f + (its.length === 1 ? -5 : 5), r, h: r > 0 ? 270 : 90 }; } else if (t.place) t.to = { f: t.place.f, r: t.place.r, h: t.place.h };
      t.longS = towS(gapOf(from, t.to));
    }
  }
  const left = tasks.filter(t => t.state !== 'DONE'), rides = Object.values(lifts).reduce((n, l) => n + l.rides.length, 0), n = Math.max(1, uses.length), clear = tasks.some(t => t.kind === 'OFF') ? towS(28) + o.hookS + o.letGoS + 15 : 0;
  const needs = { lifts: below.length ? clear + (riders ? 0 : 60) + (Math.ceil(Math.ceil(below.length / 2) / n) - 1) * rideAll + (refill ? o.rideS + towS(60) : 20) : 0, tugs: tasks.reduce((s, t) => s + (t.longS ?? 60) + o.hookS + o.letGoS + 14, 0) / o.tugs, chain: Math.max(0, ...tasks.map(t => t.chainS)) };
  return { endS: left.length ? 9000 + left.length : endS, left: left.map(t => t.jet.id), tasks: tasks.sort((a, b) => (a.callS ?? 9e9) - (b.callS ?? 9e9)), rides: Object.fromEntries(Object.values(lifts).map(l => [l.no, l.rides])), nRides: rides, needs, uses };
}
/** With each choice of the free elevators, the quickest. */
function plan(deck, goals, o) {
  const isDown = Object.values(goals).includes(null), sets = isDown ? Array.from({ length: 2 ** o.free.length - 1 }, (_, i) => o.free.filter((_, k) => (i + 1) >> k & 1)) : [[]]; let best = null;
  if (!sets.length) return { impossible: true };
  for (const uses of sets) { const x = once(deck, goals, o, uses); if (!x.impossible && (!best || x.endS < best.endS - 1 || (x.endS < best.endS + 1 && x.tasks.length < best.tasks.length))) best = x; }
  return best ?? { impossible: true };
}
/** Everybody the same type as `id`: what the respot would take if they changed goals. [{ goal, with, endS }] the quickest first. */
function choices(deck, goals, o, id) {
  const me = deck.jets.find(j => j.id === id), out = [], seen = new Set([goals[id]]);
  for (const k of deck.jets) { if (k.type !== me.type || k.id === id || seen.has(goals[k.id])) continue; seen.add(goals[k.id]); const g = { ...goals, [id]: goals[k.id], [k.id]: goals[id] }; out.push({ goal: goals[k.id], with: k.id, goals: g, endS: plan(deck, g, o).endS }); }
  return out.sort((a, b) => a.endS - b.endS);
}
if (typeof module !== 'undefined') module.exports = { plan, choices };
