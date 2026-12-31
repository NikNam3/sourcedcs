'use strict';

// Where tugs and people get along on a flight deck (docs/adr/0237): the quickest way on a grid, with the time in it. Pure.
//   roadFor(deck, mover, goal, use, now, { except })   { way: [{ f, r }, …], since, long } or null: no way. `goal` a point, or a function p => whether it will do. `since`: when it sets out, later where
//                                                      somebody comes by first. `except`: the ids nobody has to keep clear of
//   isCaught(deck, mover, now)   a tow comes upon him on his way in the next seconds: he needs another
//   isCorner(plan, p)          one gets away from there only over an elevator
//   isShut(deck, use, p)       nobody goes there: off the deck, a landing area that is READY, a catapult that launches, an elevator that is away
// Everyone keeps clear of every aircraft by its true outline (crew-room.js), of a tow where it will be when he gets there, and of the others.

const G = require('./geometry.js');
const M = require('./movers.js');
const C = require('./crew-near.js');
const { towsAhead, isAtTug } = require('./crew-room.js');
const { CELL_M, N, N_F, N_R, STEPS, at, edgesOf, edgeAt, eachNear, joined, openFor } = require('./foot-grid.js');
const { isInCatapultArea } = require('./catapult-area.js');
const P = require('./pilot-way.js');
const { boarded } = require('./lifts.js');

const REACH_M = 14, AHEAD_S = 90, NEAREST = 3, OUT_M = 9;
const LATER_S = Object.freeze([0, 8, 20, 40]); // so much later it is tried again
const EDGE_M = Object.freeze({ person: 0.5, cart: 1.2, tug: 1.9 }), MOVING_MORE_M = 0.8, LED_MORE_M = 0.7, SOON_S = 7, BY_START_M = 2.5, LEAVES_M = 9, TOW_STAYS_S = 12, CUT_OFF_S = 12, UNDER_M = 18, CLOSING_M = 0.4, MOST_ENDS = 4, BAD_M = 1.2;

function isShut(deck, use, p) {
  const { plan, lifts } = deck;
  return !G.isOnDeck(plan, p) || (use.isLandingAreaReady && G.isInLandingArea(plan, p)) || use.launching.some(no => isInCatapultArea(plan, { h: 0, ...p }, no, 'FA18'))
    || Object.keys(lifts).some(no => lifts[no].state !== 'AT_DECK' && G.isInside(plan.elevators[no].opening, p));
}

/** What one of that size meets: `blocked` cells, and `isMet(p, ms)` who is there so long from now. */
function roomFor(deck, mover, use, now, except) {
  const need = C.needOf(mover), least = { TUG: EDGE_M.tug, CART: EDGE_M.cart }[mover.role] ?? EDGE_M.person, blocked = openFor(deck, need, least);
  const byOne = new Uint8Array(N); // cells blocked by somebody who stands: between two others that touch at such a corner he would brush past him
  const isSpecial = use.isLandingAreaReady || use.launching.length || Object.values(deck.lifts).some(l => l.state !== 'AT_DECK');
  for (let i = 0; isSpecial && i < N; i += 1) if (!blocked[i] && isShut(deck, use, at(i))) blocked[i] = 1;
  const closing = boarded(deck, mover.side).map(no => deck.plan.elevators[no].opening), isClosing = (p) => closing.some(o => G.isInside(o, p) || G.toEdge(o, p) < CLOSING_M), begins = M.placeOf(mover, now); // it is to go down: nobody walks over it or stops on it, one who is on it walks off
  if (closing.length && !isClosing(begins)) for (let i = 0; i < N; i += 1) if (!blocked[i] && isClosing(at(i))) blocked[i] = 1;
  const standing = C.standingOn(deck), tows = towsAhead(deck, now, AHEAD_S * 1000), all = M.allOf(deck.teams).filter(([id, m]) => m !== mover && !except.includes(id) && deck.teams.jobs[m.side]?.state !== 'TOWING' && !(m.role !== 'CART' && M.isTogether(deck.teams.jobs[m.side])));
  const still = all.filter(([, m]) => !M.isMoving(m, now)).map(([, m]) => ({ p: M.placeOf(m, now), m: C.apart(mover.role, m.role) })), walking = all.filter(([, m]) => M.isMoving(m, now)).map(([, m]) => ({ of: m, m: C.apart(mover.role, m.role) + 0.3 }));
  for (const s of still) eachNear(s.p, s.m, (i) => { if (G.gap(at(i), s.p) < s.m) { blocked[i] = 1; byOne[i] = 1; } });
  const perSec = Array.from({ length: AHEAD_S + 1 }), far = REACH_M + 6;
  /** Who is about at that second, but for those far from everything. */
  const aboutAt = (s) => perSec[s] ??= { walkers: walking.map(w => ({ ...M.placeOf(w.of, now + s * 1000), m: M.isMoving(w.of, now + s * 1000) ? w.m + 0.6 : w.m - 0.4 })), tows: tows.flatMap(({ at: its }) => [0, 3].map(more => its[Math.min(its.length - 1, s + more)])) };
  /** One who stands at a tow already gets away from it: else he waits for it, and it for him. */
  const led = P.aheadOf(deck), start = M.placeOf(mover, now), isLeaving = (o, p) => {
    const m = G.gap(p, start);
    if (m > LEAVES_M || !(C.awayFrom(o, start) < need + MOVING_MORE_M || isAtTug(o, start, need))) return false;
    return C.awayFrom(o, p) >= Math.min(need, C.awayFrom(o, start)) - 0.05 && (!o.crew || o.crew.every(c => G.gap(c, p) >= Math.min(need, G.gap(c, start)) - 0.05));
  };
  const isMet = (p, ms) => {
    const { walkers, tows: its } = aboutAt(Math.min(AHEAD_S, Math.max(0, Math.round(ms / 1000))));
    for (const w of walkers) if ((w.f - p.f) ** 2 + (w.r - p.r) ** 2 < w.m ** 2) return true;
    for (const o of its) if (Math.abs(o.f - p.f) < far && Math.abs(o.r - p.r) < far && (C.awayFrom(o, p) < need + MOVING_MORE_M || isAtTug(o, p, need)) && !isLeaving(o, p)) return true;
    for (const { at: its } of led) for (const o of its) if (P.mayBeAt(o.m, ms / 1000) && Math.abs(o.f - p.f) < far && Math.abs(o.r - p.r) < far && C.awayFrom(o, p) < need + MOVING_MORE_M && !isLeaving(o, p)) return true;
    return false;
  };
  const isFree = (p) => edgeAt(deck.plan, p) >= least - 0.3 && !isShut(deck, use, p) && !isClosing(p) && standing.every(o => G.gap(o, p) > REACH_M + 4 || C.awayFrom(o, p) >= need - 0.15) && still.every(s => G.gap(s.p, p) >= s.m - 0.15);
  const ends = [...still.map(w => ({ p: w.p, m: w.m - 0.1 })), ...walking.map(w => ({ p: w.of.way.at(-1), m: w.m - 0.4 }))], isOpenEnd = (p) => ends.every(e => G.gap(e.p, p) >= e.m); // nobody stops where another is, or is going to
  const lastMs = Math.max(0, ...walking.map(w => M.arrivesAt(w.of) - now));
  /** Whether he can stand there from then on: until everybody who walks now has arrived, and no tow comes soon. */
  const isLeftAlone = (p, ms) => {
    for (let t = ms; t <= Math.min(AHEAD_S * 1000, Math.max(lastMs, ms + TOW_STAYS_S * 1000)); t += 1000) {
      if (t <= ms + TOW_STAYS_S * 1000 ? isMet(p, t) : aboutAt(Math.round(t / 1000)).walkers.some(w => G.gap(w, p) < w.m)) return false;
    }
    return true;
  };
  return { blocked, byOne, isMet, isFree, isOpenEnd, isLeftAlone };
}

const CORNERS = new WeakMap(), ROOMY_M = 2.3; // plan -> the cells one gets to with room to spare and not over an elevator
/** Whether one who stands there can leave only over an elevator, or through a gap beside one: whoever has nothing to do would be shut in when it goes down. */
function isCorner(plan, p) {
  if (!CORNERS.has(plan)) {
    const openings = Object.values(plan.elevators).map(e => e.opening), [f, r] = plan.teams.rack, blocked = Uint8Array.from(edgesOf(plan), (m, i) => (m < ROOMY_M || openings.some(o => G.isInside(o, at(i)) || G.toEdge(o, at(i)) < ROOMY_M) ? 1 : 0));
    CORNERS.set(plan, joined(blocked, openCell(blocked, { f, r })));
  }
  const open = CORNERS.get(plan);
  let is = true;
  eachNear(p, ROOMY_M * 1.2, (i) => { if (open[i] === 2) is = false; });
  return is;
}

/** The nearest cell that is not blocked. */
function openCell(blocked, p, within = NEAREST * CELL_M) {
  let best = null;
  eachNear(p, within, (i) => { const m = G.gap(at(i), p); if (!blocked[i] && (!best || m < best.m)) best = { i, m }; });
  return best?.i ?? null;
}

/** For one an aircraft came down upon: the nearest cell from where the rest of the deck is reached. Between it, the edge and those parked beside it he would be shut in. Else null. */
function cellOutOf(deck, mover, from, blocked) {
  if (!C.standingOn(deck).some(o => G.gap(o, from) < REACH_M + 4 && C.awayFrom(o, from) < C.needOf(mover) - 0.3)) return null;
  const { rack } = deck.plan.teams, open = rack && openCell(blocked, { f: rack[0], r: rack[1] }, OUT_M);
  if (open === null || open === undefined) return null;
  const seen = joined(blocked, open);
  return openCell(seen.map(x => (x === 2 ? 0 : 1)), from, UNDER_M);
}

const COST = new Float32Array(N), FROM = new Int32Array(N), DONE = new Uint8Array(N); // one search at a time
/** Soonest first. */
function search({ blocked, byOne, isMet }, start, isEnd, goal, msPerM, firstMs) {
  const cost = COST.fill(Infinity), from = FROM.fill(-1), done = DONE.fill(0), rows = [[start]], toGo = (i) => (goal ? G.gap(at(i), goal) : 0), first = toGo(start);
  cost[start] = 0;
  for (let k = 0; k < rows.length; k += 1) for (let n = 0; n < (rows[k]?.length ?? 0); n += 1) {
    const i = rows[k][n];
    if (done[i]) continue;
    done[i] = 1;
    if (isEnd(i)) { const cells = []; for (let j = i; j !== -1; j = from[j]) cells.unshift(j); return cells.map(at); }
    const a = Math.floor(i / N_R), b = i % N_R;
    for (const [da, db, by] of STEPS) {
      const x = a + da, y = b + db, j = x * N_R + y, c = cost[i] + by * CELL_M;
      if (x < 0 || y < 0 || x >= N_F || y >= N_R || blocked[j] || done[j] || c >= cost[j] - 0.001 || (da !== 0 && db !== 0 && (byOne[x * N_R + b] || byOne[a * N_R + y])) || isMet(at(j), firstMs + c * msPerM)) continue;
      cost[j] = c; from[j] = i; (rows[Math.max(k, Math.floor((c + toGo(j) - first) / CELL_M))] ??= []).push(j);
    }
  }
  return null;
}

/** Without the corners a straight line can cut: it is there sooner then, so who comes by is looked at again. */
function straightened(way, { isFree, isMet }, msPerM, firstMs) {
  const out = [way[0]];
  let gone = 0;
  const isClear = (p, q) => { const long = G.gap(p, q), n = Math.ceil(long / 0.8); for (let k = 1; k <= n; k += 1) { const x = { f: p.f + (q.f - p.f) * k / n, r: p.r + (q.r - p.r) * k / n }; if (!isFree(x) || isMet(x, firstMs + (gone + long * k / n) * msPerM)) return false; } return true; };
  for (let i = 0; i < way.length - 1;) {
    let j = Math.min(way.length - 1, i + 40);
    while (j > i + 1 && !isClear(way[i], way[j])) j = i + Math.max(1, Math.floor((j - i) * 0.7));
    gone += G.gap(way[i], way[j]); out.push(way[j]); i = j;
  }
  return out;
}

/** Whether he meets nobody on the whole of it, but for those about him at its start: sooner somewhere, he may be in another's way later. */
function isUnmet(way, { isMet }, msPerM, firstMs) {
  let gone = 0;
  for (let i = 1; i < way.length; i += 1) {
    const [p, q] = [way[i - 1], way[i]], long = G.gap(p, q), n = Math.ceil(long / 0.8);
    for (let k = 1; k <= n; k += 1) if (gone + long * k / n > BY_START_M && isMet({ f: p.f + (q.f - p.f) * k / n, r: p.r + (q.r - p.r) * k / n }, firstMs + (gone + long * k / n) * msPerM)) return false;
    gone += long;
  }
  return true;
}

function roadFor(deck, mover, goal, use, now, { except = [] } = {}) {
  const from = M.placeOf(mover, now), room = roomFor(deck, mover, use, now, except), start = cellOutOf(deck, mover, from, room.blocked) ?? openCell(room.blocked, from) ?? openCell(room.blocked, from, OUT_M), msPerM = 1000 / M.FAST[mover.role], isPoint = typeof goal !== 'function';
  const end = isPoint ? openCell(room.blocked, goal) : null;
  if (start === null || (isPoint && (end === null || G.gap(at(end), goal) > 2.5))) return null;
  if (isPoint && !(room.isOpenEnd(goal) && room.isFree(goal))) return null;
  if (isPoint && joined(room.blocked, start)[end] !== 2) return null;
  const bad = [], isEnd = isPoint ? i => i === end : i => goal(at(i)) && room.isOpenEnd(at(i)) && bad.every(p => G.gap(p, at(i)) >= BAD_M);
  for (const s of LATER_S) {
    if (Array.from({ length: s }, (_, i) => i).some(i => room.isMet(from, i * 1000))) break; // he cannot wait here
    let cells = null;
    for (let n = 0; n < (isPoint ? 1 : MOST_ENDS); n += 1) { // nor where a tow comes, or is held, or somebody has still to walk
      cells = search(room, start, isEnd, isPoint ? at(end) : null, msPerM, s * 1000);
      const last = cells && (isPoint ? goal : cells.at(-1) ?? from);
      if (!cells || room.isLeftAlone(last, s * 1000 + cells.length * CELL_M * msPerM)) break;
      bad.push(last);
      cells = null;
    }
    if (!cells) continue;
    const full = [{ f: from.f, r: from.r }, ...cells, ...(isPoint ? [{ f: goal.f, r: goal.r }] : [])].filter((p, i, a) => i === 0 || G.gap(p, a[i - 1]) > 0.05), short = straightened(full, room, msPerM, s * 1000);
    const way = [short, full].find(w => isUnmet(w, room, msPerM, s * 1000));
    if (!way) continue;
    return { way: way.length > 1 ? way : [way[0], way[0]], since: now + s * 1000, long: G.lengthOf(way) + s / msPerM * 1000 };
  }
  return null;
}

/** Whether one under way is met by a tow in the next seconds: it was slower or faster than thought, or began later. */
function isCaught(deck, mover, now) {
  const need = C.needOf(mover), tows = towsAhead(deck, now, SOON_S * 1000), led = P.aheadOf(deck);
  for (let s = 0; s <= SOON_S; s += 1) { const p = M.placeOf(mover, now + s * 1000); if (led.some(({ at: its }) => its.some(o => o.m <= s * 3 + 3 && G.gap(o, p) < REACH_M + 6 && C.awayFrom(o, p) < need + LED_MORE_M)) || tows.some(({ at: its }) => G.gap(its[s], p) < REACH_M + 6 && (C.awayFrom(its[s], p) < need + 0.3 || isAtTug(its[s], p, need - 0.5)))) return true; }
  return false;
}

/** Whether an aircraft stands on his next metres: it came after he set out, as a player's does. One it came down upon only has to get away from it. */
function isCutOff(deck, mover, now) {
  const need = C.needOf(mover), here = M.placeOf(mover, now), about = C.standingOn(deck).filter(o => G.gap(o, here) < REACH_M + 4 + CUT_OFF_S * M.FAST[mover.role]);
  return about.some((o) => {
    const least = Math.min(need - 0.2, C.awayFrom(o, here) - 0.05);
    for (let s = 1; s <= CUT_OFF_S; s += 0.5) if (C.awayFrom(o, M.placeOf(mover, now + s * 1000)) < least) return true;
    return false;
  });
}

module.exports = { roadFor, isShut, isCaught, isCutOff, isCorner };
