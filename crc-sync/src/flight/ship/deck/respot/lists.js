'use strict';
// A plan as it is carried out: what each tug and each elevator does, one thing after the other, and before what it has to wait for whom. No times: whoever is late makes only those wait that come after him at the same spot. Pure.
//   listsOf(plan, found, start)   { tasks: { id: Task }, order: { by: [task id] } }, `found` as run.js answers it, `start` [{ id, type, f, r, h }]
//     Task { id, by, kind, longS, needs, road | legs, side, to, isBelow | no, sides }
//       kind    DRIVE a tug without a jet over `road` · TOW a jet, `side`, over `legs` · RIDE the elevator `no` goes down with `sides` and comes up again
//       longM   how long its way is
//       needs   [[atM, id, doneM]]: it does not go past `atM` of its way before task `id` has come to `doneM` of its; Infinity: is over, its people away from the jet. A ride: 0 before it goes down, 0.01 once it has left the deck
//   freeM(task, comeOf)            how far it may go now; `comeOf(id)` how far another one is: -1 not begun, Infinity over. Less than 0: it does not begin. It is a hair before the point, so that at a corner its tug does not swing round either
// Why nobody waits for ever: each need points from a later moment of the plan to an earlier one, or was only taken in where it does not come round to itself (isRound); so there is always one that needs nothing any more.

const { onRoad, driven, posAt, tugOf, toJet, toTug, isTugOn } = require('./road.js'), { gapOf } = require('../outline.js'), W = require('../way.js'), G = require('../geometry.js');

const STEP_S = 0.5, NEAR_M = 0.5, MOST_MS = 2.5, WHEELS = [[0, 0], [5.5, 0], [-2, 2.8], [-2, -2.8]], RIDE_S = 80, PAST_M = 0.2, NEARLY_M = 0.05, BEFORE_M = 0.03, STOP_S = 5, TOW_MS = 2, EARLY_S = 10, CLEAR_S = 20;
const REACH = Object.freeze({ JET: 11, TUG: 2, HOLE: 17 }); // nothing of it is farther from its middle
const at = (p, [x, y]) => { const a = p.h * Math.PI / 180; return { f: p.f + x * Math.cos(a) - y * Math.sin(a), r: p.r + x * Math.sin(a) + y * Math.cos(a) }; };
const middleOf = (opening) => ({ f: opening.reduce((s, p) => s + p[0], 0) / opening.length, r: opening.reduce((s, p) => s + p[1], 0) / opening.length });
const isJetOn = (opening, p) => WHEELS.some(w => G.isInside(opening, at(p, w)));

/** How far it has come on its way after so long; what it waits for at a corner, where a tow stands while its tug drives round, it waits for before that, and `isDone` is it only once it has rolled on. */
function metresAt(t, s, isDone = false) {
  if (t.kind === 'RIDE' || s === Infinity) return s;
  const m = comeAt(t, s), isStill = comeAt(t, s + 0.25) - m < 0.01;
  return round(isDone && isStill && m < longOf(t) ? m + PAST_M : m);
}
const round = (m) => Math.round(m * 100) / 100, lengthOf = (way) => way.slice(1).reduce((n, p, i) => n + G.gap(way[i], p), 0);
const longOf = (t) => (t.kind === 'TOW' ? W.lengthOf(t.legs) : lengthOf(t.road));
/** So many metres after so many seconds, as posAt and onRoad have it. */
function comeAt(t, s) {
  if (t.kind !== 'TOW') return s <= 0 ? 0 : lengthOf(driven(t.road, s));
  let left = s, m = 0;
  for (const leg of t.legs) { left -= STOP_S; if (left <= 0) return m; const long = G.lengthOf(leg); if (left * TOW_MS < long) return m + left * TOW_MS; left -= long / TOW_MS; m += long; }
  return m;
}

/** Whether two would touch, or one would be over the elevator that is away. */
function isTouching(a, b, near = NEAR_M) {
  if (a.what === 'HOLE' || b.what === 'HOLE') { const [hole, o] = a.what === 'HOLE' ? [a, b] : [b, a]; return o.what === 'TUG' ? isTugOn(hole.opening, o.p) : o.what === 'JET' && isJetOn(hole.opening, o.p); }
  if (a.what === 'JET' && b.what === 'JET') return gapOf(a.p, b.p) < near;
  if (a.what === 'TUG' && b.what === 'TUG') return toTug(a.p, b.p) < near;
  return a.what === 'JET' ? toJet(a.p, b.p) < near : toJet(b.p, a.p) < near;
}

/** A tug on its road; at its end it stands as it came. */
const onTug = (road, s) => { const p = onRoad(road, s); if (p.h !== undefined) return p; const [a, b] = road.slice(-2); return { ...p, h: b ? Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI : 0 }; };

/** What each tug does, in the order of the plan. */
function tasksOf(plan, found, start) {
  const tasks = [], drive = (tug, road, callS, longS) => tasks.push({ by: `TUG${tug}`, kind: 'DRIVE', road, atS: callS, longS });
  for (const m of found.moves) drive(m.tug, m.road, m.callS, m.longS);
  for (const f of found.failed) drive(f.tug, f.road, f.callS, f.hookS - f.callS);
  for (const t of found.tows) {
    drive(t.tug, t.road, t.callS, t.longS);
    tasks.push({ by: `TUG${t.tug}`, kind: 'TOW', side: t.id, type: t.type, legs: t.legs, to: t.to, isBelow: t.isBelow, isAside: t.isAside, atS: t.goS, longS: W.towedMs(t.legs) / 1000 });
  }
  const endOf = (id) => found.tows.filter(t => t.id === id).at(-1)?.to ?? start.find(j => j.id === id);
  for (const [no, all] of Object.entries(found.rides)) for (const s of all) tasks.push({ by: `LIFT${no}`, kind: 'RIDE', no, sides: found.below.filter(b => b.belowS === s && G.isInside(plan.elevators[no].opening, endOf(b.id))).map(b => b.id), atS: s, longS: RIDE_S });
  tasks.sort((a, b) => a.atS - b.atS); tasks.forEach((t, i) => { t.id = `${t.kind[0]}${i + 1}`; t.needs = []; });
  const order = {}; for (const t of tasks) (order[t.by] ??= []).push(t.id);
  const byId = Object.fromEntries(tasks.map(t => [t.id, t]));
  for (const ids of Object.values(order)) for (let i = 1; i < ids.length; i += 1) { const [a, b] = [byId[ids[i - 1]], byId[ids[i]]]; if (a.kind === 'DRIVE' && a.atS + a.longS > b.atS) a.longS = b.atS - a.atS; } // called away while it drove
  return { tasks, order, byId };
}

const standing = (what, p, t, by) => ({ what, p, t, by, task: null, s: 0 });
/** Where each one is, moment by moment as planned: { track: [{ what, p, t, task, s }] }, each until the next begins. */
function tracksOf(plan, start, { tasks, order, byId }) {
  const tracks = Object.fromEntries(start.map(j => [`JET${j.id}`, [standing('JET', j, -Infinity)]]));
  for (const [by, ids] of Object.entries(order)) {
    if (by.startsWith('LIFT')) { tracks[by] = ids.flatMap((id) => { const t = byId[id]; return [{ what: 'HOLE', opening: plan.elevators[t.no].opening, p: middleOf(plan.elevators[t.no].opening), t: t.atS, task: id, s: 0 }, { what: 'NONE', t: t.atS + t.longS, task: id, s: Infinity }]; }); continue; }
    const track = tracks[by] = [];
    for (const id of ids) {
      const t = byId[id], n = Math.ceil(t.longS / STEP_S);
      for (let i = 0; i <= n; i += 1) {
        const s = Math.min(t.longS, i * STEP_S), when = t.atS + s;
        if (t.kind === 'DRIVE') { track.push({ what: 'TUG', p: onTug(t.road, s), t: when, task: id, s }); continue; }
        const p = { ...posAt(t.legs, s), type: t.type };
        track.push({ what: 'TUG', p: tugOf(p), t: when, task: id, s }); tracks[`JET${t.side}`].push({ what: 'JET', p, t: when, task: id, s });
      }
    }
  }
  for (const t of tasks) if (t.kind === 'RIDE') for (const side of t.sides) tracks[`JET${side}`].push({ what: 'NONE', t: t.atS, task: t.id, s: 0.01 });
  for (const track of Object.values(tracks)) track.sort((a, b) => a.t - b.t);
  return tracks;
}

/** The last one of a track before a moment that is in the way of `o`, as its place in the track; -1: none after `least`. */
function lastBy(track, o, least) {
  let lo = 0, hi = track.length; while (lo < hi) { const m = (lo + hi) >> 1; if (track[m].t <= o.t) lo = m + 1; else hi = m; }
  for (let i = lo - 1; i > least;) {
    const a = track[i];
    if (a.what === 'NONE' || !a.p) { i -= 1; continue; }
    const far = Math.hypot(a.p.f - o.p.f, a.p.r - o.p.r) - REACH[a.what] - REACH[o.what] - 1;
    if (far > 0) { i -= a.what === 'HOLE' ? 1 : Math.max(1, Math.floor(far / (MOST_MS * 4 * STEP_S))); continue; } // it was nowhere near for so long; a tug swings round faster than it drives
    if (isTouching(a, o)) return i;
    i -= 1;
  }
  return -1;
}

/** It stands there as before: that it has begun frees nothing. */
const isStart = (x) => x.s === 0 && x.what !== 'HOLE';

/** Whether it would come round to `task` past `atS` again: what has to be before `id` gets to `doneS`. */
function isRound({ byId, order }, task, atS, id, doneS) {
  const seen = {}, open = [[id, doneS]];
  while (open.length) {
    const [x, to] = open.pop();
    if (x === task.id) { if (to > atS) return true; continue; }
    if (seen[x] >= to) continue; seen[x] = to;
    const t = byId[x], ids = order[t.by], i = ids.indexOf(x);
    if (i > 0) open.push([ids[i - 1], Infinity]);
    for (const [s, y, d] of t.needs) if (s < to) open.push([y, d]);
  }
  return false;
}

/** The same with fewer: one that was over long before is waited for once, at the first of those moments. */
function thinned(t, byId) {
  const endOf = ([, id, d]) => byId[id].atS + Math.min(d, byId[id].longS + 60), out = [];
  for (const n of [...t.needs].sort((a, b) => a[0] - b[0])) {
    const last = out.findLast(x => x[1] === n[1]);
    if (last && last[2] >= n[2]) continue;
    if (last && endOf(n) + EARLY_S <= t.atS + last[0]) last[2] = n[2]; else out.push([...n]);
  }
  return out;
}

function listsOf(plan, found, start) {
  const all = tasksOf(plan, found, start), tracks = tracksOf(plan, start, all), { tasks, order, byId } = all, close = [], near = [];
  for (const t of tasks) {
    const own = t.kind === 'TOW' ? [t.by, `JET${t.side}`] : [t.by, ...(t.sides ?? []).map(s => `JET${s}`)], mine = own.flatMap(k => tracks[k].filter(o => o.task === t.id && o.p)).sort((a, b) => a.s - b.s);
    for (const [name, track] of Object.entries(tracks)) {
      if (own.includes(name)) continue;
      let least = -1;
      for (const o of mine) {
        const i = lastBy(track, o, least); if (i < 0) continue;
        const atS = Math.max(0, o.s - STEP_S), gone = track.slice(i + 1, i + 3).find(x => !isStart(x)); least = i;
        if (gone && gone.t <= o.t - STEP_S) t.needs.push([atS, gone.task, gone.s]); else close.push({ t, o, atS, track, i, name });
      }
    }
    const before = tasks.filter(x => x.kind === 'TOW' && x.atS < t.atS), last = (side) => before.filter(x => x.side === side).at(-1);
    for (const side of t.sides ?? (t.side ? [t.side] : [])) if (last(side)) t.needs.push([0, last(side).id, Infinity]);
  }
  // Two that are there within the same second: whoever came first gets clear of it, then the other goes, unless they would wait for each other.
  for (const { t, o, atS, track, i, name } of close.sort((a, b) => a.o.t - b.o.t)) {
    let k = i + 1; while (k < track.length && track[k].t < o.t + CLEAR_S && track[k].p && (isStart(track[k]) || isTouching(track[k], o))) k += 1;
    const gone = track[k];
    if (gone && gone.t < o.t + CLEAR_S && !isRound(all, t, atS, gone.task, gone.s)) t.needs.push([atS, gone.task, gone.s]); else near.push({ task: t.id, s: o.s, by: name });
  }
  for (const t of tasks) t.needs = thinned(t, byId).map(([s, id, d]) => [metresAt(t, s), id, metresAt(byId[id], d, true)]);
  for (const t of tasks) if (t.kind !== 'RIDE') t.longM = round(longOf(t));
  return { tasks: byId, order, near };
}

const freeM = (task, comeOf) => { for (const [m, id, doneM] of task.needs) if (comeOf(id) < doneM - (doneM > 0.1 ? NEARLY_M : 0)) return m - BEFORE_M; return Infinity; };

module.exports = { listsOf, freeM, comeAt, onTug, tracksOf, isTouching };
