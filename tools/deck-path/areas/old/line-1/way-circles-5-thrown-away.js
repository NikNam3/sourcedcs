'use strict';

// From the line to the way (the line: way-line.js, it stays as it was found; the searches: way-bend.js). Pure.
//   byCircles(q, tools)   { legs, line, notes } as byLine
// Each bend is a turning circle beside its corner, and the way goes straight from one circle to the next. A circle lies on the inside of the bend where that has room, else so that the turn passes through
// the corner itself, or begins (out of a place) or ends (into one) at it or a little past it: the line bends round something on its inside, the room is outside. A search only at a bend where no circle goes.
// A jet goes one way about along the line; at an end that needs the other it turns round there, in a search.

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { linesOf, sceneOf, course, bendOf, onward } = require('./way-line.js');
const { byLine, follow, pointsOf, joined, priceOf } = require('./way-bend.js');

const INSIDE_M = Object.freeze([25, 18, 13, 9, 7]), TURN_M = 7, WIDER_M = 9, PAST_M = Object.freeze([0, 3, 6, 10]), BACK_M = Object.freeze([10, 16, 24]); // turns inside; at a corner; so far past it; so far on it is back on the line
const STEP_M = 0.75, SAME_DEG = 1, MORE_DEG = 85, LINES = 3, BEFORE_M = 16, DEEP = 6, TURNS = 12, GOOD = 3, SHORT_M = 60, BEYOND_M = [10, 16, 24, 34], TRIES = 200, AGAIN = 6, OUT_M = 14, LONG_M = 10, SPARE_M = 0.5, PUSHED = 1.2, PER_DEG = 0.15; // a place every so often; no bend; turned more than the bend at most; lines tried; a search begins so far before its bend
const rad = (d) => d * Math.PI / 180, mod = (d) => ((d % 360) + 360) % 360;

/** A circle beside a place that goes `h` there: s 1 turns right, -1 left. `h` null: any way. */
const beside = (p, h, s, radius) => ({ ...onward(p, h + 90 * s, radius), s, radius });
const pointOn = (c, h) => onward(c, h - 90 * c.s, c.radius);
/** The straight from circle a on to circle b: which way it goes, or null. */
function tangent(a, b) {
  const far = G.gap(a, b), x = (a.s * a.radius - b.s * b.radius) / far; if (!(Math.abs(x) <= 1)) return null;
  return course(a, b) + 90 - Math.acos(x) * 180 / Math.PI;
}

/** What may lie at a corner between two others, the likeliest first: lists of circles. isIn, isOut: the way has to come in, go out along the line there. */
function circlesAt(x, v, y, isIn, isOut) {
  const a = course(x, v), b = course(v, y), by = bendOf(a, b), deg = Math.abs(by), s = Math.sign(by) || 1, before = G.gap(x, v), after = G.gap(v, y), out = [];
  if (deg < SAME_DEG) return [[]];
  for (const radius of INSIDE_M) { const cut = radius * Math.tan(rad(deg) / 2); if (cut <= before && cut <= after) out.push([beside(onward(v, a, -cut), a, s, radius)]); }
  const starts = PAST_M.flatMap(m => [TURN_M, WIDER_M].map(r => ({ m, c: beside(onward(v, a, m), a, s, r) }))), ends = PAST_M.filter(m => m < before).flatMap(m => [TURN_M, WIDER_M].map(r => ({ m, c: beside(onward(v, b, -m), b, s, r) })));
  if (isIn && isOut) { // past the corner and back on to the line, or off it first and in along it
    for (const { c, m } of starts) for (const on of BACK_M) if (on + m <= after) out.push([c, beside(onward(v, b, on + m), b, -s, TURN_M)]);
    for (const { c, m } of ends) for (const on of BACK_M) if (on + m <= before) out.push([beside(onward(v, a, -on - m), a, -s, TURN_M), c]);
  } else if (isIn) out.push(...starts.map(z => [z.c])); else if (isOut) out.push(...ends.map(z => [z.c]));
  else { const h = a + by / 2; for (const radius of [13, WIDER_M, TURN_M]) out.push([beside(v, h, s, radius)]); for (const m of [2, 4]) out.push([beside(onward(v, h - 90 * s, m), h, s, TURN_M)]); }
  return out;
}

/** The way from a to b { place, m }, both on the line or straight before or behind their place, all in one gear: { legs } or { stuck: the corner where nothing goes, null: none }. */
function round(t, row, ms, a, b, gear, notes) {
  const flip = (p) => (gear > 0 ? p : { ...p, h: p.h + 180 }), from = flip(a.place), to = flip(b.place), ks = row.map((_, k) => k).filter(k => k && k < row.length - 1 && ms[k] > a.m + 0.05 && ms[k] < b.m - 0.05), all = [from, ...ks.map(k => row[k]), to];
  const sets = ks.map((k, i) => ({ k, bend: Math.abs(bendOf(course(all[i], all[i + 1]), course(all[i + 1], all[i + 2]))), lists: circlesAt(all[i], all[i + 1], all[i + 2], i === 0, i === ks.length - 1) }));
  // one that does not stand along the line turns on to it where it stands
  const own = (p, h, side) => [TURN_M, WIDER_M].map(r => [beside(p, p.h, side, r)]), first = bendOf(from.h, course(all[0], all[1])), last = bendOf(course(all.at(-2), all.at(-1)), to.h);
  const isOn = Math.abs(first) < SAME_DEG, isInto = Math.abs(last) < SAME_DEG;
  if (!isOn) { sets.unshift({ k: 0, bend: Math.abs(first), lists: own(from, 0, Math.sign(first)) }); if (sets[1]) sets[1].lists = circlesAt(all[0], all[1], all[2], false, ks.length === 1 && isInto); }
  if (!isInto) { sets.push({ k: row.length - 1, bend: Math.abs(last), lists: own(to, 0, Math.sign(last)) }); if (ks.length) sets[sets.length - 2].lists = circlesAt(all.at(-3), all.at(-2), all.at(-1), isOn && ks.length === 1, false); }
  const known = notes.known[gear], sure = notes.sure[gear], ask = (key, fn) => { if (!known.has(key)) known.set(key, fn()); return known.get(key); };
  // in the middle of its turn it must have room: one look, before the whole turn is laid
  sets.forEach((z) => { if (z.k === 0 || z.k === row.length - 1 || !z.lists[0]?.length) return; const j = ks.indexOf(z.k), a0 = course(all[j], all[j + 1]), h = a0 + bendOf(a0, course(all[j + 1], all[j + 2])) / 2; z.lists = z.lists.filter(l => { if (l.length > 1) return true; const m = pointOn(l[0], h); return ask(`${m.f.toFixed(2)},${m.r.toFixed(2)} ${h.toFixed(1)}`, () => t.isNearRoom(flip({ ...m, h }))); }); });
  const none = sets.find(z => !z.lists.length); if (none) return { stuck: none.k, isNever: true };
  // a straight has room where the line would have (way-line.js); out of a place, where others stand nearer, place by place
  const isBy = (p) => Math.min(G.gap(p, t.from), G.gap(p, t.to)) < 1, isExact = (p, z, h) => { const l = straight(p, z, h).map(flip); return l.every(t.isNearRoom) && t.isClear([l]); };
  /** true, false, or 'near': free but for its ends, where its nose and its tail reach past them; those are looked at when it is the way. */
  const lineKey = (p, z) => `${p.f.toFixed(2)},${p.r.toFixed(2)} ${z.f.toFixed(2)},${z.r.toFixed(2)}`, endsOf = (p, z) => { const far = G.gap(p, z), a = Math.min(far, isBy(p) ? OUT_M : LONG_M); return [a, Math.min(far - a, isBy(z) ? OUT_M : LONG_M), far]; };
  const isStraight = (p, z, h) => G.gap(p, z) < 0.3 || ask(lineKey(p, z), () => {
    if (t.scene.isFree(onward(p, h, -LONG_M), onward(z, h, LONG_M))) return true;
    const [a, b, far] = endsOf(p, z); return (far - a - b < 0.3 || t.scene.isFree(onward(p, h, a), onward(z, h, -b))) && 'near'; });
  const isStraightExact = (p, z, h) => { const [a, b] = endsOf(p, z); return isExact(p, onward(p, h, a), h) && (b < 0.3 || isExact(onward(z, h, -b), z, h)); };
  const isTurn = (key, places) => ask(key, () => { notes.tried += 1; return places.every(x => t.isNearRoom(flip(x))); });
  const id = (c) => `${c.f.toFixed(2)},${c.r.toFixed(2)},${c.s * c.radius}`; let left = TRIES; // the same turn is looked at once, whatever comes before or after it
  const straight = (p, q, h) => { const n = Math.max(1, Math.ceil(G.gap(p, q) / 1.5)); return Array.from({ length: n + 1 }, (_, i) => ({ f: p.f + (q.f - p.f) * i / n, r: p.r + (q.r - p.r) * i / n, h })); };
  const arc = (c, h0, h1) => { const by = mod((h1 - h0) * c.s), n = Math.max(1, Math.ceil(rad(by) * c.radius / STEP_M)); return Array.from({ length: n + 1 }, (_, i) => { const h = h0 + c.s * by * i / n; return { ...pointOn(c, h), h }; }); };
  let stuck = ks[0] ?? null, deepest = -1;
  // goes h at p, on circle c (null: the start itself, on its line)
  function go(i, c, h, p, bend) {
    const lists = i < sets.length ? sets[i].lists : [[]];
    for (const list of lists) {
      if ((left -= 1) < 0) return null; const way = []; let at = { c, h, p }, is = true;
      const on = (d, h1, q, most) => { // off the circle it is on and straight to q
        const by = at.c ? mod((h1 - at.h) * at.c.s) : 0; if (at.c ? by > most && by < 359.5 : Math.abs(bendOf(at.h, h1)) > SAME_DEG) return false;
        const turned = at.c && by < 359.5 ? arc(at.c, at.h, h1) : [at.p], off = turned.at(-1), key = `${at.c ? id(at.c) : ''} ${at.h.toFixed(1)} ${h1.toFixed(1)}`;
        if (Math.cos(rad(h1)) * (q.f - off.f) + Math.sin(rad(h1)) * (q.r - off.r) < -0.05) return false;
        if (!isStraight(off, q, h1) || (turned.length > 1 && !isTurn(key, turned))) return false; const places = [...turned.slice(1), ...straight(off, q, h1).slice(1)];
        if (turned.length > 1) way.push({ key, isExact: () => t.isClear([turned.map(flip)]) }); if (known.get(lineKey(off, q)) === 'near') way.push({ key: lineKey(off, q), isExact: () => isStraightExact(off, q, h1) }); way.push(...places); at = { c: d, h: h1, p: q }; return true;
      };
      for (const d of list) { const h1 = at.c ? tangent(at.c, d) : at.h; if (h1 === null || !on(d, h1, pointOn(d, h1), bend + MORE_DEG)) { is = false; break; } }
      if (!is) continue;
      if (i >= sets.length) { // into the end
        const h1 = to.h; if (at.c ? on(null, h1, to, bend + MORE_DEG) && isAt(way, to, h1) : on(null, at.h, to, 0) && isAt(way, to, h1)) return way; continue;
      }
      if (i > deepest) { deepest = i; stuck = sets[Math.min(i + 1, sets.length - 1)].k; }
      const rest = go(i + 1, at.c, at.h, at.p, list.length ? sets[i].bend : bend); if (rest) return [...way, ...rest];
    }
    return null;
  }
  const isAt = (all1, p, h) => { const way = all1.filter(z => !z.key), q = way.length ? way.at(-1) : null, z = q && way.at(-2); return !q || !z || G.gap(z, q) < 0.01 || Math.abs(bendOf(course(z, q), h)) < 4; };
  if (!sets.length) { const l = straight(from, to, from.h); const is = isStraight(from, to, from.h); return is && (is !== 'near' || isStraightExact(from, to, from.h)) ? { legs: [l.map(flip)] } : { stuck: null }; }
  if (deepest < 0) stuck = sets[0].k; let way = null;
  // the turns of the way it is, looked at closely, once; one that is too near is out and the rest tried again
  for (let n = 0; n < AGAIN; n += 1) { left = TRIES; way = go(0, null, from.h, from, 0); if (!way) break; const bad = way.filter(z => z.key && !sure.has(z.key)).filter(z => { const is = z.isExact(); if (is) sure.add(z.key); else known.set(z.key, false); return !is; }); way = way.filter(z => !z.key); if (!bad.length) break; way = null; }
  return way ? { legs: [[from, ...way].filter((z, i, l) => !i || G.gap(z, l[i - 1]) > 0.02).map(flip)] } : { stuck };
}

/** A search (way-bend.js), what it finds marked as searched. */
function searched(...x) { const found = follow(...x); for (const f of Object.values(found)) for (const l of f.legs) l.isSearched = true; return found; }

/** As round, with a search where no circle goes. */
function along(t, line, a, b, gear, notes, deep = 0) {
  const { row, pts, back, ms, long } = line, found = round(t, row, ms, a, b, gear, notes); if (found.legs) return found.legs; if (deep >= DEEP) return null;
  const k = found.stuck ?? row.length - 1, isLast = ms[k] >= b.m - 0.05 || !ms.some((m, i) => i > k && m < b.m - 0.05 && i < row.length - 1);
  if (isLast && b.isPlace && !(a.isPlace && !ms.some((m, i) => i < k && i && m > a.m + 0.05))) { // into its place: from there back to the line
    const x = searched(t, back, b.place, 0, long, { isBackward: true, want: -gear, what: 'goal' })[-gear]; if (!x || long - x.m < a.m) return null;
    const on = along(t, line, a, { place: x.place, m: long - x.m }, gear, notes, deep + 1); return on && [...on, ...x.legs];
  }
  const p = pts.findLast(z => z.m <= ms[k] - BEFORE_M && z.m > a.m + 1 && !z.isCorner), from = p && k ? { place: { f: p.f, r: p.r, h: gear > 0 ? p.h : p.h + 180 }, m: p.m } : a, first = from === a ? [] : along(t, line, a, from, gear, notes, deep + 1), at = first ? from : a;
  const x = searched(t, pts, at.place, at.m, b.m, { want: gear, what: at === a && a.isPlace ? 'start' : 'bend', past: Math.min(b.m, ms[k] + 2), end: b })[gear]; if (!x || x.m <= a.m + 0.5) return null;
  if (x.m >= b.m - 0.05) return [...(first ?? []), ...x.legs];
  const rest = along(t, line, { place: x.place, m: x.m }, b, gear, notes, deep + 1); return rest && [...(first ?? []), ...x.legs, ...rest];
}

/** Where it may turn round between going out one way about (`out`) and in the other, the cheapest first: { m, h (which way it goes there as it comes), f, r, cost }. Past a corner, or a quarter turn beside the line. */
function turnsOn({ row, pts, ms, long }, out) {
  const all = [], push = (m) => (out < 0 ? m : long - m) * (PUSHED - 1), add = (p, m, h, left, extra) => all.push({ f: p.f, r: p.r, m, h, cost: push(m) + left * PER_DEG + extra });
  for (let k = 1; k < row.length - 1; k += 1) {
    const a = course(row[k - 1], row[k]), by = bendOf(a, course(row[k], row[k + 1])), left = 180 - Math.abs(by), cut = TURN_M * Math.tan(rad(left) / 2), s = Math.sign(by) || 1;
    if (left < 130) for (const m of [cut, cut + 4]) add(onward(row[k], a, m), ms[k], a, left, 2 * m);
    // turned some way already as it comes to stand: for a bend that is not sharp
    for (const by1 of [30, 60]) for (const side of [s, -s]) { const o = beside(row[k], a, -side, TURN_M), h = a - side * by1; add(pointOn(o, h), ms[k], h, 180 - side * s * Math.abs(by), 12); }
  }
  for (let i = 0; i < pts.length; i += 2) for (const side of [1, -1]) { const p = pts[i]; if (!p.isCorner) add(pointOn(beside(p, p.h, side, TURN_M), p.h + 90 * side), p.m, p.h + 90 * side, 180, 2 * TURN_M); }
  return all.sort((x, y) => x.cost - y.cost);
}

/** The bend at the start (`side` 0) or at the goal (1) by itself, one way about: a place on the line beyond it { place, m, legs } the jet gets to from there, or from which it gets in; null: no circle goes. */
function pastBend(q, t, all, side, gear, notes) {
  const { row, pts, ms, long } = all, last = row.length - 1, isStub = all.stubs[side], base = side ? (isStub ? ms[last - 1] : long) : isStub ? ms[1] : 0, end = side ? { place: q.to, m: long } : { place: q.from, m: 0 };
  for (const d of BEYOND_M) {
    const m = side ? base - d : base + d, p = m > 0 && m < long && pts.findLast(x => x.m <= m + 0.01 && !x.isCorner); if (!p || (side ? p.m >= base : p.m <= base)) continue;
    const at = { place: { f: p.f, r: p.r, h: gear > 0 ? p.h : p.h + 180 }, m: p.m }, { legs } = side ? round(t, row, ms, at, end, gear, notes) : round(t, row, ms, end, at, gear, notes); if (legs) return { ...at, legs };
  }
  return null;
}

/** Turned round somewhere between a and b (as pastBend has them, or found by a search), the cheapest spot that goes; no search. `isAt`: only at such a spot. */
function turned(q, t, all, out, a, b, notes, isAt = () => true) {
  const { row, ms, long } = all, from = { place: q.from, m: 0 }, to = { place: q.to, m: long }; let left = TURNS, best = null, found = 0;
  const join = (x, y, gear) => round(t, row, ms, x, y, gear, notes).legs;
  for (const z of turnsOn(all, out)) {
    if (best && (found >= GOOD || z.cost + long >= best.cost)) break; // none that is left can be cheaper
    if (!isAt(z) || (a?.isSearched && z.m < a.m) || (b?.isSearched && z.m > b.m)) continue;
    const place = { f: z.f, r: z.r, h: out > 0 ? z.h : z.h + 180 }; if (!t.isNearRoom(place)) continue;
    if ((left -= 1) < 0) break; notes.spots += 1; const at = { place, m: z.m };
    // all the way; else by the bend as it was found to go
    const past = (x, legs, isIn) => legs && (isIn ? [...legs, ...x.legs] : [...x.legs, ...legs]);
    const into = (!b?.isSearched && join(at, to, -out)) || (b && z.m < b.m && past(b, join(at, b, -out), true)); if (!into) continue;
    const way = (!a?.isSearched && join(from, at, out)) || (a && z.m > a.m && past(a, join(a, at, out), false)); if (!way) continue;
    const legs = [...way, ...into], cost = priceOf(joined(legs)); found += 1; if (!best || cost < best.cost) best = { legs, cost };
  }
  return best?.legs ?? null;
}

/** Out one way about and in the other. The bends at both ends first, they are the tight ones: a circle, else a search only there; then where it turns round between them. */
function turning(q, t, all, out, notes) {
  const { row, pts, back, ms, long } = all; let a = pastBend(q, t, all, 0, out, notes), b = pastBend(q, t, all, 1, -out, notes);
  if (a && b) return turned(q, t, all, out, a, b, notes);
  // it may turn round in the very bend that does not go
  const at = turned(q, t, all, out, a, b, notes, z => (a || z.m <= ms[1] + 0.1) && (b || z.m >= ms[row.length - 2] - 0.1)); if (at) return at;
  if (long < SHORT_M) return null; // no room for a spot between: one search does both
  if (!a) { const x = searched(t, pts, q.from, 0, long, { want: out, what: 'start' })[out]; if (!x) return null; a = { place: x.place, m: x.m, legs: x.legs, isSearched: true }; }
  if (!b) { const x = searched(t, back, q.to, 0, long, { isBackward: true, want: out, what: 'goal' })[out]; if (!x) return null; b = { place: x.place, m: long - x.m, legs: x.legs, isSearched: true }; }
  return a.m < b.m ? turned(q, t, all, out, a, b, notes) : null;
}

/** The way as one: the pieces that were searched made smooth, each between its own ends. */
const smoothed = (t, legs) => joined(legs.flatMap(l => (l.isSearched ? t.smooth([l]) : [l])));

const told = (x) => { delete x.notes.known; delete x.notes.sure; return x; };

function byCircles(q, t) {
  const notes = { known: { 1: new Map(), '-1': new Map() }, sure: { 1: new Set(), '-1': new Set() }, spots: 0, predicted: 0, tried: 0, lines: 0, turned: 0, isWhole: false, why: '', fails: {} }; Object.assign(t, { from: q.from, to: q.to, scene: sceneOf(q, TYPES[q.type].halfWidthM + SPARE_M) }); let shown = null;
  for (const line of linesOf(q)) {
    if (notes.lines >= LINES) break; notes.lines += 1; shown ??= line;
    const { row } = line, pts = pointsOf(row), long = pts.at(-1).m, back = pts.map(p => ({ ...p, h: p.h + 180, m: long - p.m })).reverse(), ms = row.map((_, k) => (k ? pts.findLast(p => p.k === k).m : 0)), all = { row, pts, back, ms, long, stubs: line.stubs };
    const [g0, g1] = [[q.from, pts[0].h], [q.to, pts.at(-1).h]].map(([e, h]) => (Math.abs(bendOf(e.h, h)) < 90 ? 1 : -1));
    if (g0 !== g1) { const legs = turning(q, t, all, g0, notes); if (legs) { notes.turned = notes.predicted = 1; return told({ legs: smoothed(t, legs), isSmooth: true, line, notes }); } }
    const isTurned = (gear) => [[q.from, pts[0].h], [q.to, pts.at(-1).h]].map(([e, h]) => (Math.abs(bendOf(e.h, h)) < 90 ? 1 : -1) !== gear);
    for (const gear of [1, -1].sort((a, b) => isTurned(a).filter(Boolean).length - isTurned(b).filter(Boolean).length)) {
      const [out, into] = isTurned(gear); let a = { place: q.from, m: 0, isPlace: true, legs: [] }, b = { place: q.to, m: long, isPlace: true, legs: [] };
      if (into) { const x = searched(t, back, q.to, 0, long, { isBackward: true, want: -gear, what: 'goalTurn' })[-gear]; if (!x) continue; b = { place: x.place, m: long - x.m, legs: x.legs }; }
      if (out) { const x = searched(t, pts, q.from, 0, long, { want: gear, what: 'startTurn' })[gear]; if (!x) continue; a = { place: x.place, m: x.m, legs: x.legs }; }
      if (a.m > b.m + 0.05) continue; const mid = along(t, all, a, b, gear, notes); if (!mid) continue;
      notes.turned = out + into; return told({ legs: smoothed(t, [...a.legs, ...mid, ...b.legs]), isSmooth: true, line, notes });
    }
  }
  const whole = byLine(q, t); return told({ ...whole, notes: { ...whole.notes, ...notes, isWhole: true } });
}

module.exports = { byCircles, circlesAt };
