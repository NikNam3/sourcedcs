'use strict';

// From the line to the way (the line: way-line.js). Pure.
//   byLine(q, tools)   { legs, line, notes }, legs null when there is none; tools: { isRoom, isClear, curvesTo, placesOf }
// Out of its place, into the other, at a sharp corner and where an arc does not fit there is a search that follows the line and stops as soon as it can go on along it, somewhere, by a short curve; pulled or pushed.
// The other corners are arcs, the widest that fits. Coming out pulled and going in pushed it turns round once: mostly the search at one of the ends does that, else there is one for it where there is most room.

const G = require('./geometry.js');
const C = require('./cells.js');
const { isSteady, bentIn, isSwung, isSwept } = require('./way-tug.js');
const { isBeside, onTo } = require('./way-on.js');
const { linesOf, freeAt, course, bendOf, onward } = require('./way-line.js');
const { moved, ARCS, TURN_M, TURN_DEG } = require('./way-search.js');

const STEP = TURN_M * TURN_DEG * Math.PI / 180, PUSHED = 1.2, PER_DEG = 0.15, STOP_M = 8;             // what counts as longer, as in way.js
const RADII_M = Object.freeze([25, 18, 13, 9, 7]), ARC_M = 1.5, SHARP_DEG = Number(process.env.SHD ?? 100), POINT_M = 2; // arcs, the widest first; a place every so often; sharper is searched; the line's points
const LOOKS = Number(process.env.LK ?? 300), MORE = Number(process.env.MO ?? 60), AHEAD_M = Object.freeze([5, 10, 17, 26]), BESIDE_M = 14, OFF_DEG = 75, ROUND_DEG = 150; // places a search looks at; and so many more once it is on the line; on to it so far ahead; from so near it, so nearly along it, turning so much
const BEFORES_M = (process.env.BE ?? '16').split(',').map(Number), END_M = 40; // a corner is begun so far before it, the first that does; the end is aimed at from so near
const IS_ALL = process.env.AL === '1';
const RADII_ON_M = Object.freeze([7, 11, 16]), SHORT_M = 80, SAME_DEG = 2;
const ROUND = Number(process.env.RO ?? 1.5); // a jet that points the other way has that much farther to go: so many times its tightest curve
const HASTE = 1.2, STEER = 0.4, CURVE = 0.12, IS_BOTH = process.env.BO === '1', LINES = Number(process.env.LN ?? 3), SPOTS = 5, SPOT_M = 10;                   // begun so far before a corner

const rad = (d) => d * Math.PI / 180;
const headed = (p, h, gear) => ({ f: p.f, r: p.r, h: gear > 0 ? h : h + 180 });
const isPushed = ([a, b]) => (b.f - a.f) * Math.cos(rad(a.h)) + (b.r - a.r) * Math.sin(rad(a.h)) < 0;
const joined = (parts) => parts.filter(l => l.length > 1).reduce((out, leg) => { if (out.length && isPushed(out.at(-1)) === isPushed(leg)) out[out.length - 1] = [...out.at(-1), ...leg.slice(1)]; else out.push(leg); return out; }, []);
const turnedBy = (legs) => legs.reduce((sum, leg) => sum + leg.slice(1).reduce((d, p, i) => d + Math.abs(bendOf(leg[i].h, p.h)), 0), 0);
const priceOf = (legs) => legs.reduce((sum, leg) => sum + G.lengthOf(leg) * (isPushed(leg) ? PUSHED : 1) + STOP_M, -STOP_M) + turnedBy(legs) * PER_DEG;

/** The line with a point every two metres: { f, r, h: which way it goes there, m: how far along, k: the corner behind it, isCorner: it is that corner, where the line goes on another way }. */
function pointsOf(row) {
  const out = []; let m = 0;
  for (let k = 1; k < row.length; k += 1) { const h = course(row[k - 1], row[k]), long = G.gap(row[k - 1], row[k]), n = Math.max(1, Math.round(long / POINT_M)); for (let i = k === 1 ? 0 : 1; i <= n; i += 1) out.push({ ...onward(row[k - 1], h, long * i / n), h, m: m + long * i / n, k, isCorner: i === n && k < row.length - 1 }); m += long; }
  return out;
}

/** The line's straights: { f, r, h, m: its first point, fromM, toM: from corner to corner }. */
function straightsOf(pts) {
  const groups = []; for (const p of pts) if (groups.at(-1)?.[0].k === p.k) groups.at(-1).push(p); else groups.push([p]);
  return groups.map((g, i) => ({ f: g[0].f, r: g[0].r, h: g[0].h, m: g[0].m, fromM: g[0].isCorner || !i ? g[0].m : groups[i - 1].at(-1).m, toM: g.at(-1).isCorner || i === groups.length - 1 ? g.at(-1).m : groups[i + 1][0].m }));
}

/** Searched from a place along the line until it can go on along it: for each way of going ('1' ahead, '-1' back) { legs, place, m, way, cost } or nothing. `past`: only on to it from there on, behind the corner; `end` { place, m }: that place itself is aimed at too, however near. `isOn`: done where it is beside the line and along it, behind `past`, and gets on to it from there; no points ahead are aimed at. `isBackward`: from the goal along the line turned about, `way` still as it is searched. */
function follow(t, pts, from, m0, toM, { isBackward = false, want = 0, what = '', past = 0, end = null, looks = LOOKS, isOn = false, onDry = null, bent = null } = {}) {
  if (looks > 1 && t.count) { t.count.searches += 1; t.count.by[what || 'corner'] = (t.count.by[what || 'corner'] ?? 0) + 1; }
  const open = C.createHeap(), done = new Set(), best = new Map(), found = {}, dearer = (way) => ((way < 0) !== isBackward ? PUSHED : 1), window = pts.filter(p => p.m > m0 - 15 && p.m < m0 + 90);
  const keyOf = (p, way) => (((Math.round(p.f) + 500) * 1000 + Math.round(p.r) + 500) * 24 + ((Math.round(p.h / TURN_DEG) % 24) + 24) % 24) * 3 + way + 1;
  const onLine = (p) => { let n = 0, least = Infinity; for (let i = 0; i < window.length; i += 1) { const d = (window[i].f - p.f) ** 2 + (window[i].r - p.r) ** 2; if (d < least) { least = d; n = i; } } return { ...window[n], off: Math.sqrt(least) }; };
  const log = t.log && { what, from, seen: [], blocked: [], joins: [], isBackward, want, leftM: toM - m0, aims: 0 }; t.log?.steps.push(log); // for the page that shows it
  if (!window.length) return found; const straights = isOn ? straightsOf(pts).filter(z => z.toM > Math.max(past, m0) && z.fromM < Math.min(toM, m0 + 90)) : [];
  open.push(0, { p: from, way: 0, steer: 0, cost: 0, before: null, on: onLine(from), bent });
  /** Between the places it came by; each such step is looked at once. */
  const isWayClear = (s) => { for (let z = s; z.before; z = z.before) { z.isClear ??= t.isClear([[z.before.p, z.p]]); if (!z.isClear) return false; } return true; };
  /** The tug where a turn begins: the place it came to before was looked at as it turned until there. */
  const isTurned = (leg) => leg.every((p, i) => { const a = leg[i - 1], b = leg[i + 1]; return (b?.k === undefined || b.k === p.k || (t.isTug({ ...p, k: b.k }) && (p.k === undefined || isSwept(t.isTug, p, p.k, b.k)))) && (a?.k === undefined || a.k === p.k || t.isTug({ ...p, k: a.k })); });
  let foundAt = 0;
  for (let n = 1; n <= looks && open.size;) {
    const at = open.pop(), key = keyOf(at.p, at.way); if (done.has(key)) continue;
    // room is looked for only where it goes on from; a place without it leaves its square to the next that comes there
    if (at.before && (!t.isRoom(at.p) || !t.isTug({ ...at.before.p, k: at.p.k }) || (at.before.p.k !== undefined && at.p.k !== undefined && !isSwept(t.isTug, at.before.p, at.before.p.k, at.p.k)))) { log?.blocked.push([at.p.f, at.p.r, t.log.last?.who]); best.delete(key); continue; }
    done.add(key); n += 1; log?.seen.push([at.p.f, at.p.r, at.p.h, at.before ? done.size : 0, at.before?.p.f ?? at.p.f, at.before?.p.r ?? at.p.r]);
    if (foundAt && n - foundAt > MORE) break;
    // on to the line from here
    if (at.on.off < BESIDE_M) for (const way of want ? [want] : [1, -1]) {
      const isAlong = Math.abs(bendOf(way > 0 ? at.p.h : at.p.h + 180, at.on.h)) <= OFF_DEG; if (!isAlong && !isOn) continue;
      const tries = [];
      const aims = []; if (!isOn) for (const ahead of AHEAD_M) { const x = window.find(p => !p.isCorner && p.m >= Math.max(past, at.on.m + ahead)); if (x && x.m <= toM && x.m >= m0 && !aims.some(a => a.x === x)) aims.push({ x, goal: headed(x, x.h, way) }); }
      if (isAlong && end && end.m - at.on.m < END_M) aims.push({ x: end, goal: end.place });
      for (const { x, goal } of aims) { for (const radius of [7, 11, 16]) for (const c of way > 0 ? t.curvesTo(at.p, goal, radius) : t.curvesTo(goal, at.p, radius)) { const deg = Math.abs(c.first) + Math.abs(c.last); if (deg > ROUND_DEG) continue; tries.push({ c, x, goal, cost: at.cost + (c.straight + rad(deg) * radius) * dearer(way) + deg * PER_DEG + (at.way && at.way !== way ? STOP_M : 0) + (toM - x.m) * dearer(way) }); } }
      if (isOn) for (const z of straights) { // on to any straight of the line, not only the nearest
        if (!isBeside(at.p, z, way)) continue;
        for (const radius of RADII_ON_M) {
          const on = onTo(at.p, z, way, radius), m = on && z.m + on.onM; if (!on || m <= Math.max(past, m0, z.fromM) || m > Math.min(toM, z.toM)) continue;
          tries.push({ on: on.places, x: { m }, goal: on.places.at(-1) ?? at.p, cost: at.cost + on.long * dearer(way) + on.deg * PER_DEG + (at.way && at.way !== way ? STOP_M : 0) + (toM - m) * dearer(way) });
        }
      }
      if (log) log.aims += tries.length;
      for (const { c, on, x, goal, cost } of tries.sort((a, b) => a.cost - b.cost)) {
        if (found[way] && cost >= found[way].cost) break;
        if (x === end && c.last === 0 && !t.isTug({ ...goal, k: 0 })) continue; const all = on ? on.every(t.isRoom) && on : t.placesOf(way > 0 ? at.p : goal, c, ARC_M, t.isRoom); if (!all) { log?.joins.push({ ...t.log.last }); continue; }
        const leg = on ? [at.p, ...on] : way > 0 ? [at.p, ...all.slice(0, -1), goal] : [at.p, ...all.slice(0, -1).reverse(), goal], legs = [];
        if (!isTurned(leg) || (x !== end && !t.isTug({ ...goal, k: 0 }))) { log?.joins.push({ who: 'TUG' }); continue; }
        { const next = bentIn(leg), still = !at.way || at.way === way ? at.bent : null; if (!isSteady([leg]) || !isSwung(still, next, 0) || (x === end && !isSwung(bentIn(leg.slice().reverse()) ?? (still && { k: still.k, m: still.m + G.lengthOf(leg) }), end.bent, 0))) { log?.joins.push({ who: 'TUG' }); continue; } }
        const steps = []; for (let s = at; s; s = s.before) steps.unshift(s); steps.forEach((s, i) => { if (!i) return; if (i === 1 || s.way !== steps[i - 1].way) legs.push([steps[i - 1].p]); legs.at(-1).push(s.p); }); if (leg.length > 1) legs.push(leg);
        if (!t.isClear([leg]) || !isWayClear(at)) { log?.joins.push({ ...t.log.last }); continue; }
        found[way] = { legs: isBackward ? legs.map(l => l.slice().reverse()).reverse() : legs, place: goal, m: x.m, way, cost }; foundAt ||= n; break;
      }
    }
    if (looks > 1) for (const arc of ARCS) {
      const p = moved(at.p, arc, STEP); const still = !at.way || at.way === arc.way ? at.bent : null; if (arc.steer && !isSwung(still, { k: arc.steer / TURN_M, m: 0 }, 0)) continue; // the tug is still on the other side
      p.k = arc.steer * arc.way && rad(bendOf(at.p.h, p.h)) / (STEP * arc.way); const next = keyOf(p, arc.way); if (done.has(next)) continue;
      const cost = at.cost + STEP * dearer(arc.way) * (1 + CURVE * Math.abs(arc.steer)) + (at.way && at.way !== arc.way ? STOP_M : 0) + STEER * Math.abs(arc.steer - at.steer); if ((best.get(next) ?? Infinity) <= cost) continue;
      best.set(next, cost); const on = onLine(p), off = want ? Math.abs(bendOf(want > 0 ? p.h : p.h + 180, on.h)) : 0; open.push(cost + HASTE * (m0 + 90 - on.m + on.off + rad(off) * TURN_M * ROUND), { p, way: arc.way, steer: arc.steer, cost, before: at, on, bent: arc.steer ? { k: arc.steer / TURN_M, m: 0 } : still && { k: still.k, m: still.m + STEP } });
    }
  }
  if (!open.size && !foundAt) onDry?.(); // nothing left to go on from
  if (log) { log.found = Object.values(found).map(x => ({ legs: x.legs, m: x.m, way: x.way })); log.isUsedUp = !open.size; }
  return found;
}

/** An arc in a corner: { places } or null when a piece is too short for it. */
function arcAt(a, c, b, radius, gear, isLast) {
  const h = course(a, c), by = bendOf(h, course(c, b)), cut = radius * Math.tan(rad(Math.abs(by)) / 2); if (cut > G.gap(a, c) || cut > G.gap(c, b) * (isLast ? 1 : 0.6)) return null;
  const s = Math.sign(by) || 1, o = onward(onward(c, h, -cut), h + 90 * s, radius), n = Math.max(1, Math.ceil(radius * rad(Math.abs(by)) / ARC_M));
  return Array.from({ length: n + 1 }, (_, i) => { const g = h + by * i / n; return headed(onward(o, g - 90 * s, radius), g, gear); });
}

/** Along the line from one place on it to another, in one gear: legs or null. */
function along(t, pts, row, a, b, gear, notes) {
  const said = (step) => t.log?.steps.push(step);
  const legs = [], ms = row.map((_, k) => (k ? pts.findLast(p => p.k === k).m : 0)), isOk = (l) => l.every(t.isRoom) && t.isClear([l]);
  const straight = (x, y) => { const n = Math.max(1, Math.ceil(G.gap(x, y) / ARC_M)); return [x, ...Array.from({ length: n - 1 }, (_, i) => ({ f: x.f + (y.f - x.f) * (i + 1) / n, r: x.r + (y.r - x.r) * (i + 1) / n, h: x.h })), y]; };
  let at = a.place, m = a.m;
  for (let n = 0; n < 12; n += 1) {
    const isAlong = (p) => Math.abs(bendOf(at.h, p.h)) < SAME_DEG; // where it goes on it stands the same way: no turning on the spot
    if (b.m - m < 0.1) return isAlong(b.place) ? legs : null;
    const k = ms.findIndex((v, i) => i && v > m + 0.1), isEnd = k < 0 || ms[k] >= b.m - 0.1, goal = isEnd ? b.place : null;
    if (goal && isAlong(goal)) { const s = straight(at, { ...goal, h: at.h }); if (isOk(s)) { legs.push(s); return legs; } } else if (!goal) {
      const by = Math.abs(bendOf(course(row[k - 1], row[k]), course(row[k], row[k + 1]))), next = ms[k + 1] <= b.m ? row[k + 1] : b.place;
      let is = false; const tried = []; if (by < SHARP_DEG) for (const radius of RADII_M) { const arc = arcAt(at, row[k], next, radius, gear, ms[k + 1] >= b.m); if (!arc) { tried.push({ radius, why: 'short' }); continue; } if (!isAlong(arc[0])) { tried.push({ radius, why: 'aslant', deg: bendOf(at.h, arc[0].h) }); continue; } const s = straight(at, { ...arc[0], h: at.h }); if (!isOk(arc) || !isOk(s)) { if (t.log) tried.push({ radius, why: 'room', ...t.log.last, arc }); } else { said({ what: 'corner', k, by, tried, found: [{ legs: [s, arc] }] }); legs.push(s, arc); at = arc.at(-1); m = ms[k] + G.gap(row[k], at); is = true; break; } }
      if (is) continue; said({ what: 'corner', k, by, tried, isSharp: by >= SHARP_DEG, place: at, found: [] });
    }
    // from somewhat before the corner, or before where it does not fit
    const until = isEnd ? b.m : ms[k]; let free = m; for (const p of pts) if (p.m > m && p.m <= until) { if (!t.isRoom(headed(p, p.h, gear))) break; free = p.m; }
    let x = null; const begun = new Set(), past = isEnd ? 0 : Math.min(b.m, ms[k] + POINT_M);
    for (const before of BEFORES_M) {
      const p = pts.findLast(q => q.m <= Math.max(m, free - before)); let from = at, m1 = m, out = null;
      if (p && p.m > m + 1) { const to = headed(p, p.h, gear), s = straight(at, { ...to, h: at.h }); if (isAlong(to) && isOk(s)) { out = s; from = to; m1 = p.m; } }
      if (begun.has(m1)) continue; begun.add(m1);
      notes.searched += 1; x = follow(t, pts, from, m1, b.m, { want: gear, what: isEnd ? 'end' : 'atCorner', past, end: b })[gear]; if (x && x.m > m + 0.5) { if (out) legs.push(out); break; } x = null;
    }
    if (!x) return null;
    legs.push(...x.legs); at = x.place; m = x.m;
  }
  return null;
}

function byLine(q, t) {
  const notes = { moved: 0, searched: 0, lines: 0, why: '', fails: {} }, fail = (why) => { notes.why = why; notes.fails[why] = (notes.fails[why] ?? 0) + 1; };
  let best = null, shown = null;
  for (const line of q.lines ?? linesOf(q)) {
    if (notes.lines >= LINES || (best && (!IS_ALL || line.cost >= best.cost))) break;
    notes.lines += 1; shown ??= line;
    const { row } = line, pts = pointsOf(row), long = pts.at(-1).m, turnedPts = pts.map(p => ({ ...p, h: p.h + 180, m: long - p.m })).reverse();
    const starts = Object.values(follow(t, pts, q.from, 0, long, { what: 'start' })), ends = Object.values(follow(t, turnedPts, q.to, 0, long, { isBackward: true, what: 'goal' })).map(x => ({ ...x, gear: -x.way, m: long - x.m }));
    if (!starts.length) fail('out of its place'); if (!ends.length) fail('into the other');
    const take = (legs) => { const way = joined(legs), cost = priceOf(way); if (!best || cost < best.cost) best = { legs: way, line, cost }; };
    const pairsOf = (a, b) => a.flatMap(s => b.map(e => ({ s, e, cost: s.cost + e.cost - long * (s.way > 0 ? 1 : PUSHED) }))).filter(({ s, e }) => s.way === e.gear && s.m <= e.m + 0.1);
    const goOn = (pairs) => pairs.sort((x, y) => x.cost - y.cost).some(({ s, e }) => { t.log?.steps.push({ what: 'pair', way: s.way, from: s.place, to: e.place }); const mid = along(t, pts, row, s, e, s.way, notes); if (mid) take([...s.legs, ...mid, ...e.legs]); else fail('along the line'); return !!mid; });
    // out and in the same way about; else turned round while it goes in, or while it comes out
    const other = (list, begin) => [1, -1].filter(way => !list.some(x => x.way === way)).flatMap(way => Object.values(begin(way)));
    const isDone = () => best?.line === line; goOn(pairsOf(starts, ends));
    if (!isDone() || IS_BOTH) { const more = other(ends, way => follow(t, turnedPts, q.to, 0, long, { isBackward: true, want: way, what: 'goalTurn' })).map(x => ({ ...x, gear: -x.way, m: long - x.m })), more1 = other(starts, way => follow(t, pts, q.from, 0, long, { want: way, what: 'startTurn' })); const had = best?.cost; if (!goOn(pairsOf(starts, more))) fail('turning at the goal'); if (!isDone() || IS_BOTH) goOn(pairsOf(more1, ends)); if (!isDone()) goOn(pairsOf(more1, more)); void had; }
    if (best?.line === line) { if (IS_ALL) continue; break; }
    // turned round where there is most room, nearer to the end where it is pushed
    for (const { s, e } of starts.flatMap(s0 => ends.map(e0 => ({ s: s0, e: e0 }))).filter(x => x.s.way !== x.e.gear && x.s.m <= x.e.m)) {
      const spots = pts.filter((p, i) => i % (SPOT_M / POINT_M) === 0 && p.m >= s.m && p.m <= e.m - 10).map(p => ({ ...p, cost: (s.way > 0 ? e.m - p.m : p.m - s.m) * (PUSHED - 1) - 3 * freeAt(q, p, 18) })).sort((x, y) => x.cost - y.cost).slice(0, SPOTS); let is = false;
      for (const p of spots) { const x = follow(t, pts, headed(p, p.h, s.way), p.m, e.m, { want: -s.way, what: 'spot' })[-s.way]; if (!x) { fail('turning round'); continue; } const a = along(t, pts, row, s, { place: headed(p, p.h, s.way), m: p.m }, s.way, notes), b = a && along(t, pts, row, x, e, -s.way, notes); if (b) { take([...s.legs, ...a, ...x.legs, ...b, ...e.legs]); is = true; break; } fail('along the line'); }
      if (is) break;
    }
  }
  // a short way is one search from end to end: out of the one place and into the other need the same deck
  if (!best && shown && pointsOf(shown.row).at(-1).m <= SHORT_M) { notes.searched += 1; const legs = t.near(q.from, q.to); t.log?.steps.push({ what: 'whole', found: legs ? [{ legs }] : [] }); if (legs) best = { legs: joined(legs), line: shown, cost: priceOf(legs) }; else fail('short, none'); }
  notes.isSearched = notes.searched > 0;
  return { legs: best?.legs ?? null, line: best?.line ?? shown, notes };
}

module.exports = { byLine, follow, pointsOf, joined, isPushed };
