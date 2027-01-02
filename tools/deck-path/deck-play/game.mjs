// The deck for whoever plays the planner: jobs are given from outside, this only carries them out. State is plain data: clone() of it is an undo.
// Empty tugs drive straight and through each other here; jets, tows, their tugs and the elevators are real.
import plan from 'CRC/src/flight/ship/deck/plans/nimitz.js'; import F from 'CRC/src/flight/ship/deck/respot/finder.js'; import B from 'CRC/src/flight/ship/deck/respot/bar.js'; import R from 'CRC/src/flight/ship/deck/respot/road.js'; import W from 'CRC/src/flight/ship/deck/way.js'; import G from 'CRC/src/flight/ship/deck/geometry.js'; import O from 'CRC/src/flight/ship/deck/outline.js'; import P from 'CRC/src/flight/ship/deck/opening.js'; import L from 'CRC/src/flight/ship/deck/respot/fill.js';
export const HOOK_S = 15, OFF_S = 15, RIDE_S = 80, NOS = Object.keys(plan.elevators);
const EFFORT = 60_000, gap = (a, b) => Math.hypot(a.f - b.f, a.r - b.r), turn = (a, b) => Math.abs(((b - a) % 360 + 540) % 360 - 180), pos = ({ f, r, h }) => ({ f, r, h }), driveS = (a, b) => gap(a, b) / 2.5 * 1.2;
export const clone = (s) => structuredClone(s), isAt = (j, p) => j.type === p.type && gap(j, p) < 1.5 && turn(j.h, p.h) < 8;
// isAuto: an elevator goes by itself with two on it; otherwise only when it is sent
export const create = (deck, tugs = 6) => ({ now: 0, isAuto: true, endS: 0, places: deck.places, locked: deck.noLift, jets: deck.jets.map(j => ({ id: j.id, type: j.type, ...pos(j), isBelow: false, isGone: false })), tugs: Array.from({ length: tugs }, (_, i) => ({ no: i + 1, at: { f: -34 + i * 5, r: 19, h: 90 }, run: null, next: null })), lifts: Object.fromEntries(NOS.map(no => [no, { awayUntil: 0, isSent: false }])), done: [], rides: [], log: [] });
const jet = (s, id) => s.jets.find(j => j.id === id), live = (s) => s.jets.filter(j => !j.isGone), rolling = (s) => s.tugs.filter(t => t.run?.goS !== undefined && t.run.thereS > s.now).map(t => t.run);
export const jobsOf = (s) => s.tugs.flatMap(t => [t.run, t.next].filter(Boolean));
export const poseOf = (s, j) => { const t = rolling(s).find(x => x.id === j.id); return t ? { ...R.posAt(t.legs, s.now - t.goS), type: j.type, isRolling: true } : { ...pos(j), type: j.type }; };
const barAt = (s, j) => R.tugOf({ ...pos(j), type: j.type, deg: B.hookDeg(plan, { ...pos(j), type: j.type }, others(s, j)) ?? 0 });
export const tugAt = (s, t) => { const x = t.run; if (!x) return t.at; if (x.goS !== undefined) return x.thereS > s.now ? R.tugOf({ ...R.posAt(x.legs, s.now - x.goS), type: x.type }) : t.at; const u = x.arriveS > x.callS ? Math.min(1, (s.now - x.callS) / (x.arriveS - x.callS)) : 1, b = x.bar; return { f: x.tugFrom.f + (b.f - x.tugFrom.f) * u, r: x.tugFrom.r + (b.r - x.tugFrom.r) * u, h: u < 1 ? Math.atan2(b.r - x.tugFrom.r, b.f - x.tugFrom.f) * 180 / Math.PI : b.h }; };
/** The others as they stand, one that rolls where it goes. */
const others = (s, but) => live(s).filter(j => j.id !== but.id).map((j) => { const t = rolling(s).find(x => x.id === j.id); return { ...(t ? pos(t.to) : pos(j)), type: j.type, id: j.id }; });
const ways = new Map(), keyOf = (o) => `${o.type}${o.f.toFixed(1)},${o.r.toFixed(1)},${o.h}`;
function wayTo(s, j, to, by = others(s, j)) { const key = `${keyOf(j)}>${keyOf({ ...to, type: '' })}|${by.map(keyOf).sort().join(';')}`; if (!ways.has(key)) { const legs = F.find({ plan, from: pos(j), to: pos(to), type: j.type, others: by, towed: [], isShut: () => false, effort: { left: EFFORT } }); ways.set(key, legs ? B.barOf(j.type, legs, B.hookDeg(plan, { ...pos(j), type: j.type }, by) ?? 0) : null); } return ways.get(key); }
/** Who stands in the way there: [ids]; empty: nobody alone does. */
const why = new Map();
export function blockers(s, id, to) {
  const j = jet(s, id), by = others(s, j), key = `${keyOf(j)}>${keyOf({ ...to, type: '' })}|${by.map(keyOf).sort().join(';')}`; if (why.has(key)) return why.get(key);
  const on = by.filter(o => gap(o, to) < 7 || O.gapOf({ ...pos(to), type: j.type }, o) < 0.4); let out = on.map(o => o.id);
  if (!on.length) { const line = (o) => { const x = to.f - j.f, y = to.r - j.r, u = Math.max(0, Math.min(1, ((o.f - j.f) * x + (o.r - j.r) * y) / (x * x + y * y || 1))); return Math.min(Math.hypot(o.f - j.f - u * x, o.r - j.r - u * y), gap(o, j), gap(o, to)); }; for (const o of [...by].sort((a, b) => line(a) - line(b)).slice(0, 7)) if (wayTo(s, j, to, by.filter(x => x !== o))) { out = [o.id]; break; } }
  why.set(key, out); return out;
}
export const isOpen = (s, id, to) => Boolean(wayTo(s, jet(s, id), to));
export const isOver = (no, p) => P.standsOver({ plan }, no, p);
/** How many of a type have no place and are not told to go below yet. */
export const belowLeft = (s, type, but = null) => live(s).filter(j => j.type === type).length - s.places.filter(p => p.type === type).length - live(s).filter(j => j.type === type && j.id !== but && (j.isBelow || jobsOf(s).some(x => x.id === j.id && x.lift))).length;
/** Where that jet may be sent: [{ kind: PLACE | LIFT | HERE, no, to }]. */
export function goalsOf(s, id) {
  const j = jet(s, id), taken = jobsOf(s).filter(x => x.id !== id), out = [];
  if (belowLeft(s, j.type, id) > 0) for (const no of NOS) {
    if (s.locked.includes(no)) continue; if (isOver(no, j)) { if (G.isInside(plan.elevators[no].opening, j) && s.lifts[no].awayUntil <= s.now && (s.isAuto || load(s, no).canGo)) out.push({ kind: 'HERE', no, to: pos(j) }); continue; }
    const two = L.onElevator(plan, no, [j.type, j.type], () => ({})) ?? [], stood = (p) => live(s).filter(o => o.id !== id && gap(o, p) < 9).length, its = two.filter(p => !taken.some(x => x.lift === no && gap(x.to, p) < 3)).sort((a, b) => stood(a) - stood(b)); // somebody may stand there still: the tow waits for him
    if (its.length) out.push({ kind: 'LIFT', no, to: pos(its[0]) });
  }
  for (const p of s.places) if (p.type === j.type && !taken.some(x => x.place === p.no) && !isAt(j, p) && !live(s).some(o => o.id !== id && isAt(o, p) && !taken.some(x => x.id === o.id))) out.push({ kind: 'PLACE', no: p.no, to: pos(p) });
  return out;
}
export const isFit = (s, id, to) => { const j = jet(s, id), p = { ...to, type: j.type }; return G.isOnDeck(plan, p) && others(s, j).every(o => gap(o, p) > 22 || O.gapOf(p, o) >= 0.5) && !jobsOf(s).some(x => x.id !== id && gap(x.to, p) < 22 && O.gapOf(p, { ...x.to, type: x.type }) < 0.5); };
const restS = (s, t, to) => { const x = t.run; if (!x) return driveS(t.at, to); const end = x.goS !== undefined ? Math.max(0, x.freeS - s.now) : Math.max(0, x.hookS - s.now) + 60 + OFF_S; return end + driveS(x.to, to); };
/** The tug that would be there first, of those with nothing waiting. */
export const bestTug = (s, id) => { const j = jet(s, id), its = s.tugs.filter(t => !t.next); const own = its.find(t => t.run?.id === id); return own ?? its.sort((a, b) => restS(s, a, j) - restS(s, b, j))[0] ?? null; };
export function give(s, tugNo, id, goal) {
  const j = jet(s, id), t = s.tugs.find(x => x.no === tugNo); if (goal.kind === 'HERE') { if (!s.isAuto) { send(s, goal.no); return true; } j.isBelow = true; s.log.push({ s: s.now, id, goal: `below from elevator ${goal.no}` }); return true; }
  if (!t || (t.run && t.next)) return false; const job = { id, type: j.type, tug: t.no, to: goal.to, place: goal.kind === 'PLACE' ? goal.no : null, lift: goal.kind === 'LIFT' ? goal.no : null, kind: goal.kind }; s.log.push({ s: s.now, id, tug: t.no, goal: goal.kind === 'LIFT' ? `elevator ${goal.no}` : goal.kind === 'PLACE' ? `place ${goal.no}` : 'aside', to: goal.to }); if (t.run) t.next = job; else { t.next = job; begin(s, t); } return true;
}
export function drop(s, tugNo, isNext) { const t = s.tugs.find(x => x.no === tugNo); if (isNext) t.next = null; else if (t.run && t.run.goS === undefined) { t.at = tugAt(s, t); t.run = null; } s.log.push({ s: s.now, tug: tugNo, goal: 'job taken back' }); }
/** Who stands on it, and whether all of them may go below: however they got there. `isReady`: no bar on them, nobody on the way to it. */
export function load(s, no) {
  const on = live(s).filter(j => isOver(no, j) && !rolling(s).some(x => x.id === j.id)), isMine = (x) => x && (x.lift === no || (x.place !== null && isOver(no, { ...x.to, type: x.type }))), types = [...new Set(on.map(j => j.type))];
  const stays = on.filter(j => !j.isBelow && (belowLeft(s, j.type) + jobsOf(s).filter(x => x.lift && on.some(o => o.id === x.id && !o.isBelow && o.type === j.type)).length <= 0 || !G.isInside(plan.elevators[no].opening, j)));
  const isTooMany = types.some(t => on.filter(j => j.type === t && !j.isBelow).length > belowLeft(s, t) + jobsOf(s).filter(x => x.lift && on.some(o => o.id === x.id && !o.isBelow && o.type === t)).length);
  return { ids: on.map(j => j.id), stays: stays.map(j => j.id), canGo: on.length > 0 && s.lifts[no].awayUntil <= s.now && !stays.length && !isTooMany, isReady: !s.tugs.some(t => t.run && on.some(j => j.id === t.run.id)) && !s.tugs.some(t => isMine(t.run) && !on.some(j => j.id === t.run.id)) };
}
export const send = (s, no) => { const x = load(s, no); if (!x.canGo) return; for (const id of x.ids) jet(s, id).isBelow = true; s.lifts[no].isSent = true; s.log.push({ s: s.now, goal: `elevator ${no} down` }); };
function begin(s, t) { const x = t.next; if (t.run || !x) return; const j = jet(s, x.id); if (s.tugs.some(o => o !== t && o.run?.id === x.id)) { x.wait = `${x.id} is still on another tug`; return; } const bar = barAt(s, j); t.next = null; delete x.wait; t.run = { ...x, from: pos(j), bar, tugFrom: t.at, callS: s.now, arriveS: s.now + driveS(t.at, bar) }; t.run.hookS = Math.ceil(t.run.arriveS + HOOK_S); /* whole seconds, as the clock here: a forecast then looks at just what will be */ }
/** Whether two tows with their tugs come too near, one setting off at a, the other at b: until both have arrived, for one that is there already stands in the other's way. */
function isMet(l, type, a, m, other, b, now) {
  const endP = a + W.towedMs(l) / 1000, endQ = b + W.towedMs(m) / 1000, end = Math.max(endP, endQ);
  for (let k = Math.max(a, b, now); k <= end; k += 0.5) {
    const p = { ...R.posAt(l, k - a), type }, q = { ...R.posAt(m, k - b), type: other }, far = gap(p, q); if (far > 34) { k += Math.floor((far - 34) / 2) / 2; continue; }
    const isThere = k > endP || k > endQ, near = isThere ? 0.4 : 1, tug = isThere ? 0.3 : 0.5; if (far < 24 && O.gapOf(p, q) < near) return true;
    if (k < endP + OFF_S && R.toJet(q, R.tugOf(p)) < tug) return true; if (k < endQ + OFF_S && R.toJet(p, R.tugOf(q)) < tug) return true;
  }
  return false;
}
const overS = (legs, type, no, fromS) => { const long = W.towedMs(legs) / 1000, on = plan.elevators[no].opening, out = []; for (let k = 0; k <= long; k += 1) { const p = { ...R.posAt(legs, k), type }; if (isOver(no, p) || R.isTugOn(on, R.tugOf(p))) out.push(fromS + k); } return out; };
export function first(s, tugNo, isNext) { const t = s.tugs.find(x => x.no === tugNo), x = isNext ? t.next : t.run; if (!x) return; x.isFirst = !x.isFirst; s.log.push({ s: s.now, tug: tugNo, id: x.id, goal: x.isFirst ? 'goes first' : 'no longer first' }); }
/** The tows that go first and have not set off: those given it, and whoever stands in the way of one of them and has a tow itself. */
export function firsts(s) { const out = s.tugs.map(t => t.run).filter(x => x?.isFirst && x.goS === undefined); for (let i = 0; i < out.length && i < 9; i += 1) { const x = out[i], j = jet(s, x.id); if (wayTo(s, j, x.to)) continue; const by = blockers(s, x.id, x.to); for (const t of s.tugs) if (t.run && t.run.goS === undefined && by.includes(t.run.id) && !out.includes(t.run)) out.push(t.run); } return out; }
/** When a tow can set off at the soonest, past all those rolling. */
const soonest = (legs, type, from, all) => { let k = from; for (; k < from + 240; k += 3) if (!all.some(o => isMet(legs, type, k, o.legs, o.type, o.goS, k))) return k; return k; };
/** The one that goes first and would have to wait longer for this tow, or would be shut in by it; null: none. */
function holdsUp(s, x, legs, its) {
  const all = rolling(s), mine = { legs, type: x.type, goS: s.now };
  for (const p of its) {
    if (p === x) return null; const j = jet(s, p.id), by = others(s, j); let way = wayTo(s, j, p.to), from = Math.max(s.now, p.hookS), rest = by;
    if (!way) { // those in its way who have a tow themselves will have gone; one without a tow: it cannot go, nobody waits for it
      const its2 = blockers(s, p.id, p.to).map(id => s.tugs.find(t => t.run?.id === id)?.run), isAll = its2.length && its2.every(Boolean); if (!isAll) continue; if (its2.includes(x)) return null;
      rest = by.map(o => { const q = its2.find(z => z.id === o.id); return q ? { ...pos(q.to), type: q.type, id: q.id } : o; }); way = wayTo(s, j, p.to, rest); if (!way) continue; from = Math.max(from, ...its2.map(q => Math.max(s.now, q.hookS) + 5));
    }
    const after = wayTo(s, j, p.to, rest.map(o => (o.id === x.id ? { ...pos(x.to), type: x.type, id: x.id } : o))); // the way it takes once this one is on its way
    if (!after || soonest(after, p.type, from, [...all, mine]) > soonest(way, p.type, from, all) + 1) return p;
  }
  return null;
}
/** One second. */
export function step(s) {
  s.now += 1; const now = s.now;
  for (const t of s.tugs) { const x = t.run; if (!x || x.goS === undefined) continue; const j = jet(s, x.id); if (x.thereS <= now && !x.isThere) { x.isThere = true; Object.assign(j, pos(x.to)); t.at = R.tugOf({ ...x.legs.at(-1).at(-1), type: j.type }); if (x.lift) j.isBelow = true; } if (x.freeS <= now) { const { legs: _, ...rest } = x; s.done.push(rest); s.endS = Math.max(s.endS, now); t.run = null; } }
  for (const t of s.tugs) begin(s, t);
  for (const no of NOS) { const l = s.lifts[no], on = live(s).filter(j => isOver(no, j) && !rolling(s).some(x => x.id === j.id)), its = on.filter(j => j.isBelow); l.wait = null; if (!its.length) { l.isSent = false; continue; } if (l.awayUntil > now) continue;
    const isMore = live(s).some(j => !j.isBelow && belowLeft(s, j.type) > 0) || jobsOf(s).some(x => x.lift && !jet(s, x.id).isBelow); if (!l.isSent && !(s.isAuto && (its.length >= 2 || !isMore))) continue;
    if (on.length > its.length) { l.wait = `${on.filter(j => !j.isBelow).map(j => j.id).join(', ')} stays and stands on it`; continue; } if (its.some(j => s.tugs.some(t => t.run?.id === j.id))) { l.wait = 'bar comes off'; continue; } const over = rolling(s).find(x => overS(x.legs, x.type, no, x.goS).some(k => k >= now)); if (over) { l.wait = `${over.id} rolls over it`; continue; }
    for (const j of its) j.isGone = true; s.rides.push({ no, s: now, ids: its.map(j => j.id) }); l.awayUntil = now + RIDE_S; l.isSent = false; s.endS = Math.max(s.endS, now + 20); }
  const its = firsts(s), rank = (t) => { const i = its.indexOf(t.run); return i < 0 ? 99 : i; };
  for (const t of [...s.tugs].sort((a, b) => rank(a) - rank(b) || (a.run?.hookS ?? 0) - (b.run?.hookS ?? 0))) { const x = t.run; if (!x || x.goS !== undefined || x.hookS > now) continue; const j = jet(s, x.id), legs = wayTo(s, j, x.to);
    if (!legs) { const by = blockers(s, x.id, x.to); x.wait = by.length ? `${by.join(', ')} in the way` : 'no way through'; continue; }
    const hole = NOS.find(no => s.lifts[no].awayUntil > now && overS(legs, x.type, no, now).some(k => k < s.lifts[no].awayUntil + 1)); if (hole) { x.wait = `elevator ${hole} is down`; continue; }
    const met = rolling(s).find(o => isMet(legs, x.type, now, o.legs, o.type, o.goS, now)); if (met) { x.wait = `lets ${met.id} pass`; continue; }
    const p = its.length ? holdsUp(s, x, legs, its) : null; if (p) { x.wait = `lets ${p.id} go first`; continue; }
    const s1 = W.towedMs(legs) / 1000; delete x.wait; Object.assign(x, { legs, goS: now, thereS: now + s1, freeS: now + s1 + OFF_S }); }
  return s;
}
/** The two jets nearest to each other now, for the tests. */
export function nearest(s) { const its = live(s).map(j => ({ ...poseOf(s, j), id: j.id })), out = { m: 9, ids: '' }; for (let i = 0; i < its.length; i += 1) for (let k = i + 1; k < its.length; k += 1) if ((its[i].isRolling || its[k].isRolling) && gap(its[i], its[k]) < 24) { const m = O.gapOf(its[i], its[k]); if (m < out.m) Object.assign(out, { m, ids: `${its[i].id}/${its[k].id}`, s: s.now }); } return out; }
/** What is still to do: [{ id, isBelow }] places without their jet and jets too many. */
export const left = (s) => ({ places: s.places.filter(p => !live(s).some(j => isAt(poseOf(s, j), p) && !rolling(s).some(x => x.id === j.id))), below: live(s).length - s.places.length });
export const isDone = (s) => { const x = left(s); return !x.places.length && x.below <= 0 && !s.tugs.some(t => t.run); };
export const lifts = NOS.map(no => ({ no, on: plan.elevators[no].opening }));
if (typeof window !== 'undefined') window.GAME = { HOOK_S, OFF_S, RIDE_S, NOS, clone, create, jobsOf, poseOf, tugAt, blockers, isOpen, goalsOf, isFit, bestTug, give, drop, send, load, first, firsts, nearest, step, left, isDone, isAt, belowLeft, lifts };
