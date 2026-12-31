'use strict';
// Who goes where and in which order, settled before the first tug moves. Pure but for the clock given to `best`.
//   assign(plan, jets, places, lifts)  { id: goal }: every place to a jet of its type so that all together have the least way; who is left over goes below. Who stands on a place already keeps it
//   run({ plan, start, places, tugs, tugsAt, rnd, weight })  { endS, tows: [{ id, type, tug, from, to, legs, callS, hookS, goS, thereS, freeS, isBelow, isAside }], isDone, waiting }
// The rules: a place that shuts another one in is filled after it (back to front, `round` of the place). Among those that can go the nearest to its place first, one that others wait for sooner.
// The human's strategy (2026-12-31): who stands in the middle leaves first, blocking or not, it makes room; filled are the hangar, then the places at the deck's edge, then the second and third rows.
// Nothing is fixed before it can go (the human, 2026-12-31): a free tug takes the best of all pairs of a jet and a place of its type that go now; one that is stuck on the hook lets go and takes another.
// `noLift`: the elevators that carry nobody now, a player's spot is on them or he is.
// One tug more than `tugs` stays free for a landing. Two on an elevator, and it is away for a ride.

const W = require('../way.js'), G = require('../geometry.js'), { onElevator, isTugged } = require('./fill.js'), { road, onRoad, driven, isTugOn, posAt, tugOf, toJet, toTug, isDeck } = require('./road.js'), { hasTugRoom, tugAngle, awayFrom, SIDEWAYS } = require('../crew-near.js'), { gapOf } = require('../outline.js'), { barOf, hookDeg } = require('./bar.js'), { squaresOf } = require('../squares.js'), F = require('./finder.js');
const HOOK_S = 15, UNHOOK_S = 15, // the bar is on already: twice as many bars as tugs that tow, their crews are at the next jets
   TUG_MS = 2.5, RIDE_S = 80, STEP_S = 5, NEAR_M = 42, PATIENCE_S = 60, PLACES = 4, DETOUR_S = 30, MOST_ASIDE = 5, BESIDE_M = 14, AGAIN_S = 15, APART_M = 0.4, EFFORT = 60_000, rad = (d) => d * Math.PI / 180;
const gap = (a, b) => Math.hypot(a.f - b.f, a.r - b.r), pos = ({ f, r, h }) => ({ f, r, h }), turn = (a, b) => Math.abs(((b - a) % 360 + 540) % 360 - 180);

/** On its whole way the tug needs room beside those that stand there; at both ends it is ahead of the nose. */
function cheapest(cost) { // Hungarian method; rows <= columns
  const n = cost.length, m = cost[0].length, u = Array(n + 1).fill(0), v = Array(m + 1).fill(0), p = Array(m + 1).fill(0), way = Array(m + 1).fill(0);
  for (let i = 1; i <= n; i += 1) { p[0] = i; let j0 = 0; const least = Array(m + 1).fill(Infinity), used = Array(m + 1).fill(false);
    do { used[j0] = true; const i0 = p[j0]; let d = Infinity, j1 = 0; for (let j = 1; j <= m; j += 1) if (!used[j]) { const c = cost[i0 - 1][j - 1] - u[i0] - v[j]; if (c < least[j]) { least[j] = c; way[j] = j0; } if (least[j] < d) { d = least[j]; j1 = j; } }
      for (let j = 0; j <= m; j += 1) if (used[j]) { u[p[j]] += d; v[j] -= d; } else least[j] -= d; j0 = j1; } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0); }
  const out = Array(n); for (let j = 1; j <= m; j += 1) if (p[j]) out[p[j] - 1] = j - 1; return out;
}
/** What each place has to wait for: `after`, the numbers of the places it would shut in. Worked out once for an end state. */
function order(plan, places, out) {
  const goals = [{ ...out }, { ...out, h: out.h + 180 }], isIn = (p, others, by) => goals.some(g => F.find({ plan, from: g, to: pos(p), type: p.type, others, towed: [], by, isShut: () => false, effort: { left: EFFORT } })); // into it, not out of it: it is pushed back in
  const all = places.map((p, no) => ({ ...p, no, after: [] }));
  const waitsFor = (a, b, seen = new Set()) => a.after.some(n => n === b.no || (!seen.has(n) && waitsFor(all[n], b, seen.add(n)))); // however many stand between
  for (const p of all) {
    const rest = all.filter(q => q !== p), by = new Set(); if (isIn(p, rest, by)) continue;
    const near = rest.filter(q => by.has(q) || gap(q, p) < 26).filter(q => q.round <= p.round).filter(q => !waitsFor(p, q)).sort((a, b) => gap(b, p) - gap(a, p)), here = rest.filter(q => (!near.includes(q) && q.round >= p.round) || waitsFor(p, q)); // those it waits for stand there for sure
    for (const q of near) if (waitsFor(q, p)) continue; else if (isIn(p, [...here, q])) here.push(q); else q.after.push(p.no);
  }
  // Filled from the back (the human, 2026-12-31): of those that stand side by side, however many, whoever gets out later is put there first.
  const group = all.map((_, no) => no), rootOf = (no) => (group[no] === no ? no : rootOf(group[no]));
  for (const p of all) for (const q of all) if (q.no > p.no && gap(p, q) < GROUP_M) group[rootOf(q.no)] = rootOf(p.no);
  for (const p of all) for (const q of all) if (q.round > p.round && rootOf(q.no) === rootOf(p.no) && !p.after.includes(q.no)) p.after.push(q.no);
  return all;
}
const GROUP_M = 15, TURN_S = 20, EDGE_M = 11, isInner = (plan, p) => G.toEdge(plan.hull, p) > EDGE_M;
const middle = (plan, no) => { const o = plan.elevators[no].opening; return { f: o.reduce((s, p) => s + p[0], 0) / o.length, r: o.reduce((s, p) => s + p[1], 0) / o.length }; };
function assign(plan, jets, places, lifts) {
  const to = {};
  for (const type of new Set(jets.map(j => j.type))) {
    const mine = jets.filter(j => j.type === type), its = places.filter(p => p.type === type), below = Array(Math.max(0, mine.length - its.length)).fill(null);
    const cost = mine.map(j => [...its.map(p => { const m = gap(j, p); return m < 1.5 && turn(j.h, p.h) < 8 ? -60 : m + turn(j.h, p.h) * 0.08 + 25 + (isInner(plan, j) && isInner(plan, p) ? 30 : 0); }), ...below.map(() => (Object.keys(plan.elevators).some(no => isOver(plan, no, j) && G.isInside(plan.elevators[no].opening, j)) ? -120 : 25) + Math.min(...lifts.map(no => gap(j, middle(plan, no)))))]);
    cheapest(cost).forEach((c, i) => { to[mine[i].id] = c < its.length ? its[c] : null; });
  }
  return to;
}

const PER_DEG = 0.15, lengthOf = (legs) => W.lengthOf(legs) + PER_DEG * legs.reduce((s, l) => s + l.slice(1).reduce((x, p, i) => x + turn(l[i].h, p.h), 0), 0), ideals = new Map();
/** Its way with nobody there. */
/** Where one may stand aside for a while: all over the deck, but on no elevator. */
const aside = new WeakMap();
function asideSpots(plan) {
  if (!aside.has(plan)) {
    const out = [], lifts = Object.values(plan.elevators).map(e => e.opening);
    for (let f = -150; f <= 150; f += 10) for (let r = -30; r <= 30; r += 6) for (const h of [0, 90, 180, 270]) { const p = { f, r, h }; if (G.toEdge(plan.hull, p) > 11 && G.isOnDeck(plan, p) && G.toEdge(plan.island, p) > 11 && !lifts.some(o => G.isInside(o, p) || G.toEdge(o, p) < 11)) out.push(p); }
    aside.set(plan, out);
  }
  return aside.get(plan);
}
const idealOf = (q) => { const key = JSON.stringify([q.type, q.from, q.to]); if (!ideals.has(key)) ideals.set(key, F.find({ ...q, others: [], towed: [], by: undefined, isShut: () => false, isTowable: undefined, isQuick: true })); return ideals.get(key); };
const memo = new Map(); // `type and place > goal` -> the ways found, for all attempts
function run({ plan, start, places, tugs = 4, tugsAt = null, rnd = Math.random, weight = {}, mostS = 7200, noLift = [] }) {
  const w = { near: 1, deep: 40, frees: 25, noise: 0, below: 0, liftsLast: 0, middle: 60, row: 90, chain: 90, isStrict: false, ...weight }, jets = start.map(j => ({ ...j, state: 'WAITS' })), lifts = Object.fromEntries(Object.keys(plan.elevators).map(no => [no, { awayUntil: 0, on: [] }]));
  const isStoodOn = (no, but) => noLift.includes(no) || jets.some(j => j !== but && j.state !== 'BELOW' && !lifts[no].on.includes(j) && isOver(plan, no, (j.state === 'TOWED' || j.state === 'CALLED') && j.goal ? { ...j.goal, type: j.type } : j)), final = assign(plan, jets, places, Object.keys(lifts).filter(no => !places.some(p => p.on === no)).concat(places.every(p => p.on) ? ['2'] : []));
  for (const j of jets) { j.final = final[j.id]; if (j.final && gap(j, j.final) < 1.5 && turn(j.h, j.final.h) < 8) j.state = 'DONE'; }
  // who stands on an elevator and goes below rides at once, without a tug (the human, 2026-12-31)
  for (const j of jets) if (!j.final) { const no = Object.keys(lifts).find(n => !noLift.includes(n) && G.isInside(plan.elevators[n].opening, j)); if (no) { j.state = 'ONLIFT'; j.isGoingBelow = true; j.sinceS = -60; j.goal = pos(j); lifts[no].on.push(j); } }
  // some go below and somebody stands over every elevator that may move: those over the one with the fewest leave it for a while, also when they stay there in the end
  const usable = Object.keys(lifts).filter(no => !noLift.includes(no)), overOf = (no) => jets.filter(j => j.final && isOver(plan, no, j)), waitsOn = usable.filter(no => lifts[no].on.length && overOf(no).length);
  const over = waitsOn.length ? waitsOn.map(overOf) : jets.some(j => !j.final) ? usable.map(overOf) : [], clears = over.length && (waitsOn.length || over.every(o => o.length)) ? over.sort((a, b) => a.length - b.length)[0] : [];
  for (const j of clears) j.state = 'WAITS';
  /** An elevator is away or will go by itself; one with somebody else on it who stays does not. */
  const isLiftBusy = () => Object.entries(lifts).some(([no, l]) => l.awayUntil > now || (l.on.length && !isStoodOn(no)));
  const gang = Array.from({ length: tugs }, (_, i) => ({ no: i + 1, at: tugsAt?.[i] ?? { f: -34 + i * 5, r: 19, h: 90 }, freeS: 0, job: null })), tows = [], failed = [], moves = []; let now = 0, lastS = 0, asides = 0, idleS = 0, isLoose = false;
  // `isAhead`: as it will be once those with a tug called have gone where they go
  const ahead = (but) => jets.filter(j => j !== but && j.state !== 'BELOW' && !(j.state !== 'WAITS' && j.isGoingBelow)).map(j => (j.state === 'TOWED' || j.state === 'CALLED' ? { ...pos(j.goal), type: j.type } : { ...pos(j), type: j.type }));
  const standing = (but) => jets.filter(j => j !== but && j.state !== 'BELOW').map(j => (j.state === 'TOWED' ? { ...pos(j.goal), type: j.type } : { ...pos(j), type: j.type }));
  const towed = () => tows.filter(t => t.goS <= now && t.thereS > now).map(t => ({ legs: t.legs, alongM: W.alongAfter(t.legs, (now - t.goS) * 1000) }));
  const isShut = (p) => Object.entries(lifts).some(([no, l]) => l.awayUntil > now && G.isInside(plan.elevators[no].opening, p));
  /** Whether it or its tug comes too near to one that rolls or to his tug, second by second. */
  /** Where a tug is so long from now, by all that is settled: on its way, on a bar, or where it let go. */
  const tugAt = (t, s) => { if (t.next && now + s >= t.next.callS) return onRoad(t.next.road, now + s - t.next.callS); const x = tows.find(o => o.tug === t.no && o.thereS > now); if (x) return tugOf({ ...posAt(x.legs, now + s - x.goS), type: x.type }); const m = t.job ?? t.move; return m ? onRoad(m.road, now + s - m.callS) : t.at; };
  const busyS = () => Math.max(0, ...gang.map(t => { const x = tows.find(o => o.tug === t.no && o.thereS > now), m = t.job ?? t.move; return t.next ? t.next.callS + t.next.longS - now : x ? x.thereS - now : m ? m.callS + m.longS - now : 0; }));
  /** The tugs it or its own would touch on that way; `isIdle`: only those that just stand about. */
  const tugsMet = (j, legs, isIdle = false, offS = 0) => { const others = gang.filter(t => t.job?.jet !== j && (!isIdle || isStill(t))), long = Math.max(W.towedMs(legs) / 1000, isIdle ? 0 : busyS()) + 1, met = new Set(); for (let s = 0; s <= long; s += 0.5) { const p = { ...posAt(legs, s), type: j.type }, a = tugOf(p); for (const t of others) { if (met.has(t)) continue; const q = tugAt(t, offS + s); if (toJet(p, q) < 0.5 || toTug(a, q) < 0.5) met.add(t); } } return met; };
  const barAt = (j) => tugOf({ ...pos(j), type: j.type, deg: hookDeg(plan, { ...pos(j), type: j.type }, standing(j)) ?? 0 });
  const isBy = (legs, type, { jet = null, tug = null }) => legs.some(leg => leg.some((p) => { const at = { ...p, type }; if (jet && gap(p, jet) < 22 && gapOf(at, jet) < APART_M) return true; return tug !== null && gap(p, tug) < 24 && (toJet(at, tug) < 0.5 || toTug(tugOf(at), tug) < 0.5); }));
  /** Whether a tug may be sent there now: its jet can leave as soon as it is on the bar, or right after others that can; and the tug stands in nobody's way who waits to leave. { legs, deps } or null. */
  const hookable = (j, g) => {
    const jobs = gang.filter(t => t.job).map(t => t.job), bar = barAt(j), way = wayTo(j, g, 'STANDING') ?? wayTo(j, g, false, true) ?? wayTo(j, g, false);
    if (!way || jobs.some(x => x.plain && isBy(x.plain, x.type, { tug: bar }))) return null;
    const deps = jobs.filter(x => (g.after && x.jet.final && g.after.includes(x.jet.final.no)) || isBy(way, j.type, { jet: { ...pos(x.jet), type: x.type }, tug: barAt(x.jet) }));
    if (deps.some(x => x.goS === undefined && x.jet.final?.after?.includes(g.no))) return null; // that one waits for this one
    return deps.some(x => x.goS === undefined && x.deps.some(d => d.goS === undefined)) ? null : { legs: way, deps };
  };
  const isStill = (t) => !t.next && !t.job && (t.move ? t.move.isAhead : t.freeS <= now); // one on its way to where it will wait may be called or sent aside
  const isMeeting = (j, legs) => liftWait(legs, j.type) > 0 || tugsMet(j, legs).size > 0 || tows.some((t) => { if (t.goS > now || t.thereS <= now) return false;
    for (let s = 0; now + s <= t.thereS + 2; s += 0.5) { const p = { ...posAt(legs, s), type: j.type }, q = { ...posAt(t.legs, now + s - t.goS), type: t.type }; if (gap(p, q) > 34) continue; if (gap(p, q) < 24 && gapOf(p, q) < 1) return true; if (toJet(q, tugOf(p)) < 0.5) return true; } return false; });
  /** A tug that stands about in the way of a tow drives aside; one that still tows as soon as it has let go: `fromS` seconds from now. */
  const makeWay = (t, j, legs, fromS = 0) => { const steps = legs.flat().map(p => ({ ...p, type: j.type })), at = (s) => ({ jets: jetsAt(fromS + s), holes: holesAt(fromS + s), tugs: gang.filter(o => o !== t).map(o => tugAt(o, fromS + s)) }), isAside = (p) => { for (const h of [0, 90]) { const x = { ...p, h }; if (steps.some(q => gap(q, x) < 22 && (toJet(q, x) < 0.8 || toTug(tugOf(q), x) < 0.8))) return false; } return true; };
    const by = road(plan, t.at, isAside, at, Math.max(0, busyS() - fromS)); if (!by) return false; const move = { tug: t.no, road: by.way, callS: now + fromS, longS: by.s }; t.aheadS = now + fromS + by.s + AGAIN_S; if (fromS > 0) { t.next = move; return true; } t.move = move; moves.push(move); t.freeS = now + by.s; return true; };
  /** Whether it can leave now if those that still tow get out of its way as soon as they have let go; they are told to then. */
  const isLeftFree = (j, legs) => { if (!isMeeting(j, legs)) return true; const told = []; for (const t of tugsMet(j, legs)) { const x = tows.find(o => o.tug === t.no && o.freeS > now); if (!x || t.next || t.job || !makeWay(t, j, legs, Math.ceil((x.freeS - now) / STEP_S) * STEP_S)) break; told.push(t); } if (told.length && !isMeeting(j, legs)) return true; for (const t of told) t.next = null; return false; };
  /** The human, 2026-12-31: an empty tug steps aside for a tow, if that takes it less time than the tow would stand. Those that drive find another road past it, or stand aside until it is by; false: one of them cannot, then nobody is told. */
  const giveWay = (own, j, legs) => {
    if (liftWait(legs, j.type) > 0) return false; const met = [...tugsMet(j, legs)], isDriving = (t) => !t.next && (t.job ? now < t.job.hookS - HOOK_S : t.move && now < t.move.callS + t.move.longS); const isTowing = (t) => !t.next && !t.job && tows.some(o => o.tug === t.no && o.freeS > now), towing = met.filter(t => !isDriving(t) && isTowing(t)); if (!met.length || !met.every(t => isDriving(t) || isTowing(t))) return false;
    const long = W.towedMs(legs) / 1000, was = met.filter(isDriving).map(t => { const m = t.job ?? t.move; return { t, m, road: m.road, longS: m.longS, hookS: m.hookS, freeS: t.freeS }; });
    const jetsBy = (s) => jetsAt(s).filter(x => gap(x, j) > 0.1).concat({ ...posAt(legs, s), type: j.type }), steps = Array.from({ length: Math.ceil(long / 2) + 1 }, (_, i) => ({ ...posAt(legs, i * 2), type: j.type }));
    const isAside = (p) => [0, 90].every(h => { const x = { ...p, h }; return !steps.some(q => gap(q, x) < 22 && (toJet(q, x) < 0.8 || toTug(tugOf(q), x) < 0.8)); });
    const isFreeAt = (s) => !tugsMet(j, legs, false, s).size && !tows.some(o => o.goS <= now && o.thereS > now && isMet(legs, j.type, now + s, o.legs, o.type, o.goS)); let standS = STEP_S; while (standS <= 90 && !isFreeAt(standS)) standS += STEP_S; // so long the tow stands if they all drive on
    // one that still tows drives aside as soon as it has let go
    const isLater = towing.every(t => { const x = tows.find(o => o.tug === t.no && o.freeS > now); return makeWay(t, j, legs, Math.ceil((x.freeS - now) / STEP_S) * STEP_S); });
    const isAll = isLater && was.every(({ t, m }) => {
      const at = tugAt(t, 0), end = m.road.at(-1), all = (off) => (s) => ({ jets: jetsBy(off + s), holes: holesAt(off + s), tugs: gang.filter(o => o !== t).map(o => (o === own ? tugOf({ ...posAt(legs, off + s), type: j.type }) : tugAt(o, off + s))) });
      const set = (way, s) => { m.road = [...driven(m.road, now - m.callS), ...way.slice(1)]; m.longS = now + s - m.callS; if (t.job) m.hookS = now + s + HOOK_S; else t.freeS = now + s; return true; };
      const past = road(plan, at, end, all(0), long); if (past) return set(past.way, past.s);
      const by = road(plan, at, isAside, all(0), long); if (!by) return false;
      for (let s = STEP_S; s <= long + STEP_S; s += STEP_S) { const on = road(plan, by.way.at(-1), end, all(by.s + s), Math.max(0, long - by.s - s)); if (on) return set([...by.way.slice(0, -1), { ...by.way.at(-1), waitS: s }, ...on.way.slice(1)], by.s + s + on.s); }
      return false; });
    if (isAll && was.reduce((n, { m, longS }) => n + m.longS - longS, 0) < standS && !isMeeting(j, legs)) return true; for (const t of towing) t.next = null; for (const { t, m, road: old, longS, hookS, freeS } of was) { m.road = old; m.longS = longS; if (hookS !== undefined) m.hookS = hookS; t.freeS = freeS; } return false; };
  /** Whether two tows with their tugs come too near, the one setting off at a, the other at b. */
  const isMet = (l, type, a, m, other, b) => { const end = Math.min(a + W.towedMs(l) / 1000, b + W.towedMs(m) / 1000) + 2; for (let s = Math.max(a, b); s <= end; s += 1) { const p = { ...posAt(l, s - a), type }, q = { ...posAt(m, s - b), type: other }; if (gap(p, q) > 34) continue; if ((gap(p, q) < 24 && gapOf(p, q) < 1) || toJet(q, tugOf(p)) < 0.5 || toJet(p, tugOf(q)) < 0.5) return true; } return false; };
  /** In how many seconds one can set off at the soonest, past all that roll and one more. */
  const earliest = (j, legs, more) => { const all = [...tows.filter(t => t.goS <= now && t.thereS > now).map(t => ({ legs: t.legs, type: t.type, s: t.goS })), ...more]; for (let s = Math.ceil(liftWait(legs, j.type) / STEP_S) * STEP_S; s <= 90; s += STEP_S) if (!all.some(o => isMet(legs, j.type, now + s, o.legs, o.type, o.s))) return s; return 95; };
  /** Whether one that waited long would have to wait longer still if this one went first. */
  const isDelaying = (j, legs, x) => earliest(x.j, x.legs, [{ legs, type: j.type, s: now }]) > x.s + STEP_S;
  const waitsBar = (p) => jets.some(o => (o.state === 'WAITS' || o.state === 'CALLED') && toTug(tugOf({ ...pos(o), type: o.type }), p) < 0.5);
  // An elevator that rides is up again at a known moment (the human, 2026-12-31): the bar goes on and the tow sets off before, as long as the elevator is up when its wheels or its tug come onto it.
  /** In how many seconds one can set off on that way at the soonest, by the elevators. */
  const liftWait = (legs, type) => { const away = Object.entries(lifts).filter(([, l]) => l.awayUntil > now); if (!away.length) return 0; let most = 0; const long = W.towedMs(legs) / 1000; for (const [no, l] of away) { const on = plan.elevators[no].opening; for (let s = 0; s <= long + 1; s += 1) { const p = { ...posAt(legs, s), type }, a = p.h * Math.PI / 180; if ([p, { f: p.f + 5.5 * Math.cos(a), r: p.r + 5.5 * Math.sin(a) }].some(x => G.isInside(on, x)) || isTugOn(on, tugOf(p))) { most = Math.max(most, l.awayUntil - now - s + 1); break; } } } return most; };
  /** Round an elevator that rides if there is a way, else over it, once it is up. */
  const wayTo = (j, goal, withTows, isQuick = false, isDetour = false) => wayBy(j, goal, withTows, isQuick, isDetour) ?? (withTows === true && !isQuick ? null : Object.values(lifts).some(l => l.awayUntil > now) ? wayBy(j, goal, withTows, isQuick, isDetour, true) : null);
  const wayBy = (j, goal, withTows, isQuick, isDetour, isOver = false) => {
    if (withTows === true && !isQuick) { // the way as if nobody rolled is known; only if it meets one that does another is tried
      const way = wayTo(j, goal, 'STANDING'); if (!way || !isMeeting(j, way)) return way; return null; // it waits
    }
    const others = withTows ? standing(j) : ahead(j), under = [];
    const shut = isOver ? '' : Object.keys(lifts).filter(no => lifts[no].awayUntil > now).join(), at = (o) => `${o.type}${o.f},${o.r},${o.h}`, by = new Set(), q = { plan, from: pos(j), to: pos(goal), type: j.type, others, towed: under, by, isShut: isOver ? () => false : isShut, isQuick, effort: { left: EFFORT } };
    const withBar = (way) => (way ? barOf(j.type, way, hookDeg(plan, { ...pos(j), type: j.type }, others) ?? 0) : null);
    if (under.length) return withBar(F.find(q));
    // a way known from before is still good while it is open and those that kept a shorter one shut are still there; none, while all of those are
    const key = `${isQuick}|${at(j)}>${at({ ...pos(goal), type: '' })}|${shut}`, list = memo.get(key) ?? memo.set(key, []).get(key), here = new Set(others.map(at)), all = [...here].sort().join(';');
    for (const m of list) { if (m.known.has(all)) return m.known.get(all); if (!m.by.every(x => here.has(x))) continue; if (!m.way) { m.known.set(all, null); return null; } const way = F.isOpen({ ...q, by: undefined, effort: undefined }, m.way) && withBar(m.way); if (way) { m.known.set(all, way); return way; } }
    const way = withBar(F.find(q)); if (way) { const ideal = idealOf(q); if (ideal && lengthOf(way) > lengthOf(ideal) * 1.1 + 3) { const steps = ideal.flat(); for (const o of others) if (steps.some(p => gap(p, o) < 20)) by.add(o); } } // a longer one: whoever stands by the short one may be why
    list.push({ way, by: [...by].map(at), known: new Map([[all, way]]) }); return way;
  };
  /** One whose tug is under way or there, and that waits for nobody: whose place has to be filled after it may be called, it sets off after it. */
  const leavesFirst = (o) => { const x = gang.find(t => t.job?.jet === o)?.job; return Boolean(x) && x.deps.every(d => d.goS !== undefined); };
  /** Its place, if nobody stands there and none it would shut in is still to come. */
  const goalOf = (j) => {
    if (j.final && w.isStrict && !isLoose && isInner(plan, j.final) && !isInner(plan, j) && !jets.some(o => o !== j && o.state === 'WAITS' && o.final && gap(o.final, j) < 9) && jets.some(o => o !== j && o.state === 'WAITS' && !(o.final && isInner(plan, o.final)))) return null; // the rows inside last
    if (j.final) { const g = j.final, on = g.on; if (on && lifts[on].on.length) return null;
      if (jets.some(o => o !== j && o.state !== 'DONE' && o.state !== 'TOWED' && !(o.state === 'CALLED' && leavesFirst(o)) && o.final && g.after.includes(o.final.no))) return null;
      if (g.on && jets.filter(o => o.state === 'WAITS' && !o.final).length > w.liftsLast) return null; // the elevators are for those that go below first
      return ahead(j).some(o => gap(o, g) < 7 || (gap(o, g) < 22 && gapOf({ ...pos(g), type: j.type }, o) < APART_M)) ? null : g; } // by the true outlines: the way finder lets it come as near as its place is
    for (const no of Object.keys(lifts).sort((a, b) => (lifts[a].awayUntil > now) - (lifts[b].awayUntil > now) || gap(j, middle(plan, a)) - gap(j, middle(plan, b)))) { const l = lifts[no]; if (l.on.length >= 2 || isStoodOn(no, j)) continue; const two = onElevator(plan, no, ['F14', 'F14'], () => ({})), g = two.find(s => !l.on.some(o => o.goal && gap(o.goal, s) < 3)); if (g) return { ...g, lift: no }; }
    return null;
  };
  /** Whoever has nothing to do drives to one of the next jets of the order known from before (`weight.next`, their ids) and waits beside it, out of everybody's way. */
  const goAhead = () => {
    const isLeft = (id) => jets.some(j => j.id === id && j.state === 'WAITS'), idle = gang.filter(t => isStill(t) && !t.move); for (const t of gang) if (t.aheadOf && !isLeft(t.aheadOf)) t.aheadOf = null;
    const next = (weight.next ?? []).filter(id => isLeft(id) && !gang.some(t => t.aheadOf === id)), some = idle.filter(t => !t.aheadOf && !(t.aheadS > now)), pairs = next.slice(0, some.length).flatMap(id => { const j = jets.find(x => x.id === id), bar = barAt(j); return some.map(t => ({ t, id, bar, m: gap(t.at, bar) })); }).sort((a, b) => a.m - b.m);
    for (const { t, id, bar, m } of pairs) { if (t.aheadOf || gang.some(x => x.aheadOf === id)) continue; if (m < BESIDE_M) { t.aheadOf = id; continue; }
      const rolling = gang.filter(x => x.job?.plain).map(x => ({ type: x.job.type, places: x.job.plain.flat() })), isBeside = (p) => gap(p, bar) < BESIDE_M && gap(p, bar) > 4 && !rolling.some(o => o.places.some(q => gap(q, p) < 16 && toJet({ ...q, type: o.type }, p) < 1));
      const by = road(plan, t.at, isBeside, s => ({ jets: jetsAt(s), holes: holesAt(s), tugs: gang.filter(o => o !== t).map(o => tugAt(o, s)) }), busyS()); if (!by) { t.aheadS = now + AGAIN_S; continue; }
      t.aheadOf = id; t.move = { tug: t.no, road: by.way, callS: now, longS: by.s, isAhead: true, of: id }; moves.push(t.move); t.freeS = now + by.s; }
  };
  /** The elevators that are away so long from now. */
  const holesAt = (s) => Object.entries(lifts).filter(([, l]) => l.awayUntil > now + s).map(([no]) => plan.elevators[no].opening);
  /** Whether a tug is on that elevator, or comes over it, before it would be up again. */
  const isDrivenOver = (no) => { const on = plan.elevators[no].opening; for (const t of gang) for (let s = 0; s <= RIDE_S; s += 1) if (isTugOn(on, tugAt(t, s))) return true; return false; };
  /** Whoever stands about on it drives off. */
  const clearLift = (no) => { const on = plan.elevators[no].opening; for (const t of gang) if (isStill(t) && !t.move && isTugOn(on, t.at)) { const by = road(plan, t.at, p => !isTugOn(on, p), s => ({ jets: jetsAt(s), holes: holesAt(s), tugs: gang.filter(x => x !== t).map(x => tugAt(x, s)) }), RIDE_S); if (by) { t.move = { tug: t.no, road: by.way, callS: now, longS: by.s }; moves.push(t.move); t.freeS = now + by.s; } } };
  const jetsAt = (s) => jets.filter(j => j.state !== 'BELOW').map((j) => { const t = j.state === 'TOWED' && tows.find(x => x.id === j.id && x.thereS > now); return { type: j.type, ...(t ? posAt(t.legs, now + s - t.goS) : pos(j)) }; });
  const drive = (t, j) => gap(t.at, j) / TUG_MS * 1.2;
  for (; now < mostS && jets.some(j => j.state !== 'DONE' && j.state !== 'BELOW'); now += STEP_S) {
    for (const t of tows) if (t.thereS <= now && !t.isOver) { t.isOver = true; const j = jets.find(x => x.id === t.id); Object.assign(j, pos(t.to)); j.goal = null; if (t.lift) { j.state = 'ONLIFT'; j.sinceS = now; j.goal = t.to; } else j.state = t.isAside ? 'WAITS' : 'DONE'; }
    for (const [no, l] of Object.entries(lifts)) if (l.on.length && l.awayUntil <= now && l.on.every(j => j.state === 'ONLIFT') && !isStoodOn(no) && now >= Math.max(...l.on.map(j => j.sinceS)) + UNHOOK_S && (l.on.length === 2 || !jets.some(j => j.state === 'WAITS' && !j.final) || l.on[0].sinceS < 0 || now > l.on[0].sinceS + 60)) { if (isDrivenOver(no)) { clearLift(no); continue; } for (const j of l.on) { j.state = 'BELOW'; j.belowS = now; } l.on = []; l.awayUntil = now + RIDE_S; l.rides = [...(l.rides ?? []), now]; lastS = Math.max(lastS, now + 20); }
    for (const t of gang) if (t.next && t.next.callS <= now) { t.move = t.next; t.next = null; moves.push(t.move); t.freeS = t.move.callS + t.move.longS; }
    for (const t of gang) if (t.move && t.move.callS + t.move.longS <= now) { t.at = t.move.road.at(-1); t.move = null; } else if (t.move?.isAhead) t.at = onRoad(t.move.road, now - t.move.callS);
    // those whose tug is on the bar set off as soon as nobody comes by
    const first = []; // the ways of those that waited long: whoever comes after them does not go through there
    for (const t of gang.filter(x => x.job && x.job.goS === undefined && now >= x.job.hookS).sort((a, b) => a.job.hookS - b.job.hookS)) { const job = t.job, j = job.jet; j.state = 'WAITS'; const good = wayTo(j, job.to, 'STANDING'); let way = good && isLeftFree(j, good) ? good : wayTo(j, job.to, true, false, now - job.hookS >= DETOUR_S); if (way && job.to.after?.some(no => jets.some(o => o !== j && o.state !== 'DONE' && o.state !== 'TOWED' && o.final?.no === no))) way = null; else if (way && first.some(x => isDelaying(j, way, x))) way = null; else if (!way && good && !job.to.after?.some(no => jets.some(o => o !== j && o.state !== 'DONE' && o.state !== 'TOWED' && o.final?.no === no)) && !first.some(x => isDelaying(j, good, x)) && giveWay(t, j, good)) way = good; else if (!way && now - job.hookS >= TURN_S) { const plain = wayTo(j, job.to, 'STANDING'); if (plain) first.push({ j, legs: plain, s: earliest(j, plain, []) }); }
      if (way) { const s = W.towedMs(way) / 1000; j.state = 'TOWED'; j.goal = job.to; Object.assign(job, { goS: now, thereS: now + s, freeS: now + s + UNHOOK_S, legs: way }); tows.push(job); t.at = tugOf({ ...job.legs.at(-1).at(-1), type: j.type }); t.freeS = job.freeS; t.job = null; lastS = Math.max(lastS, job.freeS); }
      else { const plain = wayTo(j, job.to, 'STANDING'); if (plain) for (const x of tugsMet(j, plain, true)) makeWay(x, j, plain); }
      if (!way && now > job.hookS + (w.patience ?? PATIENCE_S)) { const by = new Set(), others = standing(j); F.find({ plan, from: pos(j), to: pos(job.to), type: j.type, others, towed: [], by, isShut, isQuick: true, effort: { left: EFFORT } }); failed.push({ id: j.id, type: j.type, tug: t.no, from: job.from, to: job.to, callS: job.callS, hookS: job.hookS, endS: now, tugFrom: job.tugFrom, road: job.road, by: [...by].map(o => jets.find(q => q !== j && gap(q.goal && q.state !== 'WAITS' ? q.goal : q, o) < 0.5)?.id).filter(Boolean).slice(0, 4) }); if (job.lift) lifts[job.lift].on = lifts[job.lift].on.filter(x => x !== j); j.goal = null; j.isGoingBelow = false; j.notUntil = now + 60; t.at = barAt(j); t.freeS = now + 20; t.job = null; } else if (!way) { j.state = 'CALLED'; } }
    const free = gang.filter(isStill); if (!free.length) continue;
    const waits = jets.filter(j => j.state === 'WAITS' && !(j.notUntil > now)); let can = [];
    const pairsOf = (isQuick) => { for (const j of waits) { if (can.filter(c => c.j === j).length) continue;
      const its = [j.final, ...waits.filter(o => o !== j && o.type === j.type && o.final !== j.final).map(o => o.final)], seen = new Set(), mine = j.final;
      const open = its.filter(g => { const k = g ? g.no : 'below'; if (seen.has(k)) return false; seen.add(k); return true; }).sort((x, y) => (x === mine ? -1 : y === mine ? 1 : 0) || (x ? gap(x, j) : 40) - (y ? gap(y, j) : 40)); let n = 0;
      for (const f of open) { if (n >= (isQuick ? PLACES : 1)) break; const owner = f === mine ? null : waits.find(o => o !== j && o.type === j.type && o.final === f); if (owner) owner.final = mine; j.final = f; const g = goalOf(j), way = g && wayTo(j, g, false, isQuick); if (g) n += 1; if (owner) owner.final = f; j.final = mine; if (way && liftWait(way, j.type) <= HOOK_S + Math.min(...free.map(t => drive(t, j)))) can.push({ j, g, f, s: W.towedMs(way) / 1000 }); } } };
    pairsOf(true); if (new Set(can.map(c => c.j)).size < free.length) pairsOf(false); // by the search only where the plain curves do not do
    if (!can.length && waits.length && !gang.some(t => t.job) && !tows.some(t => t.thereS > now) && !isLoose) { isLoose = true; continue; } // no other way: one of the inner rows after all
    if (w.trace) w.trace({ now, free: free.map(t => t.no), can: can.map(c => c.j.id), why: waits.map((j) => { const g = j.final, id = (o) => o.id, row = g && isInner(plan, g);
      const taken = g && jets.filter(o => o !== j && o.state !== 'BELOW' && gap(o.state === 'TOWED' || o.state === 'CALLED' ? o.goal : o, g) < 7).map(id), later = g && jets.filter(o => o !== j && o.state === 'WAITS' && o.final && g.after.includes(o.final.no)).map(id);
      return `${j.id}: ${can.some(c => c.j === j) ? 'can' : !g ? `hangar, lifts ${Object.entries(lifts).map(([no, l]) => `${no}:${l.awayUntil > now ? 'away' : l.on.length >= 2 ? 'full' : isStoodOn(no, j) ? 'parked on' : 'free'}`).join(' ')}` : [taken.length && `place taken by ${taken}`, later.length && `behind ${later}`, row && w.isStrict && !isLoose && 'row, waits for the edge', g.on && jets.some(o => o.state === 'WAITS' && !o.final) && `on lift ${g.on}`, !isTugged(plan, j, ahead(j)) && 'no tug room'].filter(Boolean).join('; ') || 'no way'}`; }) });
    // nobody can, and nobody is on the way: one of them stands aside for a while
    if (weight.isAsked && !can.length && waits.length && !gang.some(t => t.job) && !tows.some(t => t.thereS > now) && !isLiftBusy()) return { now, tows, asked: waits.map(j => { const g = goalOf(j), f = j.final; return `${j.id} r${j.round} -> ${f ? `${Math.round(f.f)}/${Math.round(f.r)} r${f.round}` : 'below'}: ${!g ? (f && standing(j).some(o => gap(o, f) < 7) ? 'place taken' : `behind ${jets.filter(o => o !== j && o.state !== 'DONE' && o.final && (o.final.round ?? 1) > (f?.round ?? 1) && gap(o.final, f ?? j) < NEAR_M).map(o => o.id)}`) : !isTugged(plan, j, standing(j)) ? 'no tug room' : (() => { const by = new Set(), e = { left: 600000 }, x = F.find({ plan, from: pos(j), to: pos(g), type: j.type, others: standing(j), towed: [], isShut, by, effort: e }); return x ? 'way with more effort' : `no way, by ${[...by].map(o => jets.find(q => q.f === o.f && q.r === o.r)?.id ?? 'goal').join(' ')} left ${e.left}`; })()}`; }) };
    if (!can.length && waits.length && !gang.some(t => t.job) && !tows.some(t => t.thereS > now) && !isLiftBusy()) {
      const spots = asideSpots(plan);
      const inWay = new Map(waits.map(j => [j, waits.filter(o => o !== j && o.final && gap(o.final, j) < 9).length + (clears.includes(j) && !j.asides ? 10 : 0) - (j.asides ?? 0) * 2 + rnd() * 0.9]));
      for (const j of [...waits].sort((a, b) => inWay.get(b) - inWay.get(a))) { const g = spots.filter(p => !standing(j).some(o => gap(o, p) < 17) && !waits.some(o => o !== j && o.final && gap(o.final, p) < 14)).sort((a, b) => gap(a, j) - gap(b, j)).slice(0, 8).find(p => wayTo(j, p, false)); if (g) { j.asides = (j.asides ?? 0) + 1; can.push({ j, g: { ...g, isAside: true }, s: 60 }); break; } }
      if (!can.length || (asides += 1) > MOST_ASIDE) break; // this order leads nowhere
    }
    // for whom do others wait: those that stand near the way out
    const behind = (g) => { const deep = (no, n) => (n > 9 ? 0 : Math.max(0, ...waits.filter(o => o.final?.after?.includes(no)).map(o => 1 + deep(o.final.no, n + 1)))); return g.no === undefined ? 0 : deep(g.no, 0); }; // how many one after the other wait for that place to be filled
    const score = ({ j, g, s }, t) => w.near * (s + drive(t, j)) - w.deep * ((g.round ?? 1) - 1) - (g.lift ? w.below : 0) - (isInner(plan, j) ? w.middle : 0) + (!g.lift && !g.isAside && isInner(plan, g) ? w.row : 0) - w.chain * behind(g) - w.frees * waits.filter(o => o !== j && (gap(o, j) < 16 || (o.final && gap(o.final, j) < 9))).length + rnd() * w.noise;
    if (can.length) isLoose = false;
    while (free.length && can.length) {
      can = can.filter(c => free.some(t => !c.no?.has(t.no))); if (!can.length) break;
      const pairs = free.flatMap(t => can.filter(c => !c.no?.has(t.no)).map(c => ({ t, c, x: score(c, t) }))).sort((a, b) => a.x - b.x), { t, c } = pairs[0], bar = barAt(c.j), hook = hookable(c.j, c.g); if (!hook) { can = can.filter(x => x !== c); continue; } let by = road(plan, t.at, bar, s => ({ jets: jetsAt(s), holes: holesAt(s), tugs: gang.filter(o => o !== t).map(o => tugAt(o, s)) }), busyS());
      if (!by) { (c.no ??= new Set()).add(t.no); if (free.every(x => c.no.has(x.no))) can = can.filter(x => x !== c); if (can.length || gang.some(x => x.job || x.move) || tows.some(x => x.thereS > now) || (idleS += STEP_S) < 40) continue; }
      idleS = 0; const arrive = now + (by ? by.s : drive(t, c.j) * 1.5);
      if (c.f !== undefined && c.f !== c.j.final) { const owner = waits.find(o => o !== c.j && o.type === c.j.type && o.final === c.f && o.state === 'WAITS'); if (owner) owner.final = c.j.final; c.j.final = c.f; }
      t.job = { plain: hook.legs, deps: hook.deps, longS: arrive - now, id: c.j.id, type: c.j.type, jet: c.j, tug: t.no, from: { ...pos(c.j), deg: hookDeg(plan, { ...pos(c.j), type: c.j.type }, standing(c.j)) ?? 0 }, to: { ...pos(c.g), after: c.g.after }, lift: c.g.lift ?? null, isBelow: Boolean(c.g.lift), isAside: Boolean(c.g.isAside), callS: now, tugFrom: t.at, road: by?.way ?? [t.at, bar], isThrough: !by, hookS: arrive + HOOK_S };
      c.j.state = 'CALLED'; c.j.goal = c.g.isAside ? c.g : c.j.final ?? t.job.to; c.j.isGoingBelow = Boolean(c.g.lift); if (c.g.lift) { lifts[c.g.lift].on.push(c.j); c.j.goal = t.job.to; }
      t.move = null; t.aheadOf = null; free.splice(free.indexOf(t), 1); can = can.filter(x => x.j !== c.j).filter(x => { if (x.g.isAside) return false; const kept = x.j.final, owner = x.f === kept ? null : waits.find(o => o !== x.j && o.state === 'WAITS' && o.type === x.j.type && o.final === x.f); if (x.f !== kept && !owner) return false; if (owner) owner.final = kept; x.j.final = x.f; const back = () => { if (owner) owner.final = x.f; x.j.final = kept; }; const was = isLoose; isLoose = isInner(plan, x.g); const g = goalOf(x.j); isLoose = was; if (g) x.g = g; const is = g && (wayTo(x.j, g, false, true) || wayTo(x.j, g, false)); back(); return Boolean(is); });
    }
    goAhead();
  }
  const waiting = jets.filter(j => j.state !== 'DONE' && j.state !== 'BELOW').map(j => j.id);
  return { failed, moves, endS: Math.round(lastS), isDone: !waiting.length, waiting, tows: tows.map(({ jet, isOver: _, plain, deps, ...t }) => t), below: jets.filter(j => j.state === 'BELOW').map(j => ({ id: j.id, belowS: j.belowS })), kept: jets.filter(j => j.state === 'DONE' && !tows.some(t => t.id === j.id)).map(j => j.id), rides: Object.fromEntries(Object.entries(lifts).map(([no, l]) => [no, l.rides ?? []])) };
}
const isOver = (plan, no, p) => { const o = plan.elevators[no].opening, c = Math.cos(rad(p.h)), s = Math.sin(rad(p.h)); return [[8, 0], [4, 0], [0, 0], [-4, 0], [-8, 0], [-2, 4], [-2, -4]].some(([x, y]) => G.isInside(o, { f: p.f + x * c - y * s, r: p.r + x * s + y * c })); };

module.exports = { run, assign, order, turned: barOf, count: F.count };
