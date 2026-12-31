'use strict';

// From the line to the way (the line: way-line.js, it stays as it was found; the searches: way-bend.js). Pure.
//   byCircles(q, tools)   { legs, line, notes } as byLine
// Each bend is a turning circle beside its corner, and the way goes straight from one circle to the next. A circle lies on the inside of the bend where that has room, else so that the turn passes through
// the corner itself, or begins (out of a place) or ends (into one) at it or a little past it: the line bends round something on its inside, the room is outside. A search only at a bend where no circle goes.
// A jet goes one way about along the line; at an end that needs the other it turns round there, in a search.

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { isSteady, bentAt, isSwung, isSwept } = require('./way-tug.js');
const { linesOf, sceneOf, course, bendOf, onward } = require('./way-line.js');
const { byLine, follow, pointsOf, joined, isPushed } = require('./way-bend.js');

const INSIDE_M = Object.freeze([25, 18, 13, 9, 7]), TURN_M = 7, WIDER_M = 9, PAST_M = Object.freeze([0, 3, 6, 10]), BACK_M = Object.freeze([10, 16, 24]); // turns inside; at a corner; so far past it; so far on it is back on the line
const STEP_M = 0.75, SAME_DEG = 1, MORE_DEG = 85, LINES = 3, BEFORE_M = 16, DEEP = 6, TRIES = 200, AGAIN = 6, OUT_M = 14, LONG_M = 10, SPARE_M = 0.625, AHEAD_M = 5.1; // a place every so often; no bend; turned more than the bend at most; lines tried; a search begins so far before its bend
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
  const flip = (p) => (gear > 0 ? p : p.k === undefined ? { ...p, h: p.h + 180 } : { ...p, h: p.h + 180, k: -p.k }), from = flip(a.place), to = flip(b.place), ks = row.map((_, k) => k).filter(k => k && k < row.length - 1 && ms[k] > a.m + 0.05 && ms[k] < b.m - 0.05), all = [from, ...ks.map(k => row[k]), to];
  const sets = ks.map((k, i) => ({ k, bend: Math.abs(bendOf(course(all[i], all[i + 1]), course(all[i + 1], all[i + 2]))), lists: circlesAt(all[i], all[i + 1], all[i + 2], i === 0, i === ks.length - 1) }));
  // one that does not stand along the line turns on to it where it stands
  const own = (p, h, side) => [TURN_M, WIDER_M].map(r => [beside(p, p.h, side, r)]), first = bendOf(from.h, course(all[0], all[1])), last = bendOf(course(all.at(-2), all.at(-1)), to.h);
  const isOn = Math.abs(first) < SAME_DEG, isInto = Math.abs(last) < SAME_DEG;
  if (!isOn) { sets.unshift({ k: 0, bend: Math.abs(first), lists: own(from, 0, Math.sign(first)) }); if (sets[1]) sets[1].lists = circlesAt(all[0], all[1], all[2], false, ks.length === 1 && isInto); }
  if (!isInto) { sets.push({ k: row.length - 1, bend: Math.abs(last), lists: own(to, 0, Math.sign(last)) }); if (ks.length) sets[sets.length - 2].lists = circlesAt(all.at(-3), all.at(-2), all.at(-1), isOn && ks.length === 1, false); }
  const known = notes.known[gear], sure = notes.sure[gear], ask = (key, fn) => { if (!known.has(key)) known.set(key, fn()); return known.get(key); };
  // in the middle of its turn it must have room: one look, before the whole turn is laid
  sets.forEach((z) => { if (z.k === 0 || z.k === row.length - 1 || !z.lists[0]?.length) return; const j = ks.indexOf(z.k), a0 = course(all[j], all[j + 1]), h = a0 + bendOf(a0, course(all[j + 1], all[j + 2])) / 2; z.lists = z.lists.filter(l => { if (l.length > 1) return true; const m = pointOn(l[0], h); return ask(`${m.f.toFixed(2)},${m.r.toFixed(2)} ${h.toFixed(1)}`, () => t.isNearRoom(flip({ ...m, h, k: l[0].s / l[0].radius }))); }); });
  const none = sets.find(z => !z.lists.length); if (none) return { stuck: none.k, isNever: true };
  // a straight has room where the line would have (way-line.js); out of a place, where others stand nearer, place by place
  const isBy = (p) => Math.min(G.gap(p, t.from), G.gap(p, t.to)) < 1, isExact = (p, z, h) => { const l = straight(p, z, h).map(flip); return l.every(t.isNearRoom) && t.isClear([l]); };
  /** true, false, or 'near': free but for its ends, where its nose and its tail reach past them; those are looked at when it is the way. */
  const lineKey = (p, z) => `${p.f.toFixed(2)},${p.r.toFixed(2)} ${z.f.toFixed(2)},${z.r.toFixed(2)}`, endsOf = (p, z) => { const far = G.gap(p, z), a = Math.min(far, isBy(p) ? OUT_M : LONG_M); return [a, Math.min(far - a, isBy(z) ? OUT_M : LONG_M), far]; };
  /** The tug on the straight's first and last metres: so far ahead of the nose it goes where the jet, that turns off, never comes by. */
  const isTugBy = (p, z, h) => { const far = G.gap(p, z), is = (m) => t.isTug(flip({ ...onward(p, h, m), h, k: 0 })); for (let m = 0; m < Math.min(far, AHEAD_M); m += STEP_M * 2) if (!is(m) || !is(far - m)) return false; return is(far); };
  const isStraight = (p, z, h) => G.gap(p, z) < 0.3 || (isTugBy(p, z, h) && ask(lineKey(p, z), () => {
    if (t.scene.isFree(onward(p, h, -LONG_M), onward(z, h, LONG_M))) return true;
    const [a, b, far] = endsOf(p, z); return (far - a - b < 0.3 || t.scene.isFree(onward(p, h, a), onward(z, h, -b))) && 'near'; }));
  const isStraightExact = (p, z, h) => { const [a, b] = endsOf(p, z); return isExact(p, onward(p, h, a), h) && (b < 0.3 || isExact(onward(z, h, -b), z, h)) && t.isClear([straight(p, z, h).map(flip)]); }; // behind its ends its nose and tail still reach into them
  const isTurn = (key, places) => ask(key, () => { notes.tried += 1; return [places[0], places.at(-1)].every(x => isBy(x) || (t.isTug(flip({ ...x, k: 0 })) && t.isTug(flip({ ...x, k: x.k / 2 })))) && places.every(x => t.isNearRoom(flip(x))); }); // the tug is ahead of the jet: before a turn and behind it it is still, or again, straight before the nose
  const id = (c) => `${c.f.toFixed(2)},${c.r.toFixed(2)},${c.s * c.radius}`; let left = TRIES; // the same turn is looked at once, whatever comes before or after it
  const straight = (p, q, h) => { const n = Math.max(1, Math.ceil(G.gap(p, q) / 1.5)); return Array.from({ length: n + 1 }, (_, i) => ({ f: p.f + (q.f - p.f) * i / n, r: p.r + (q.r - p.r) * i / n, h })); };
  const arc = (c, h0, h1) => { const by = mod((h1 - h0) * c.s), n = Math.max(1, Math.ceil(rad(by) * c.radius / STEP_M)); return Array.from({ length: n + 1 }, (_, i) => { const h = h0 + c.s * by * i / n; return { ...pointOn(c, h), h, k: c.s / c.radius }; }); };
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
        if (!isSwung(at.c ? { k: gear * at.c.s / at.c.radius, m: 0 } : a.bent, d ? { k: gear * d.s / d.radius, m: 0 } : b.bent, G.gap(off, q))) return false; // the tug has to get to the other side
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
  if (!sets.length) { const l = straight(from, to, from.h); const is = isSwung(a.bent, b.bent, G.gap(from, to)) && isStraight(from, to, from.h); return is && (is !== 'near' || isStraightExact(from, to, from.h)) ? { legs: [l.map(flip)] } : { stuck: null }; }
  if (deepest < 0) stuck = sets[0].k; let way = null;
  // the turns of the way it is, looked at closely, once; one that is too near is out and the rest tried again
  for (let n = 0; n < AGAIN; n += 1) { left = TRIES; way = go(0, null, from.h, from, 0); if (!way) break; const bad = way.filter(z => z.key && !sure.has(z.key)).filter(z => { const is = z.isExact(); if (is) sure.add(z.key); else known.set(z.key, false); return !is; }); way = way.filter(z => !z.key); if (!bad.length) break; way = null; }
  return way ? { legs: [[from, ...way].filter((z, i, l) => !i || G.gap(z, l[i - 1]) > 0.02).map(flip)] } : { stuck };
}

const dryKey = (p, isBackward) => `${isBackward ? 'in' : 'out'} ${p.f.toFixed(2)},${p.r.toFixed(2)} ${mod(p.h).toFixed(1)}`;
/** A search (way-bend.js), what it finds marked as searched; the same one is made once for a tow. */
function searched(notes, ...x) {
  const [, , p, m, to, o] = x, key = [notes.lines, o.what, p.f.toFixed(2), p.r.toFixed(2), p.h.toFixed(1), m.toFixed(2), to.toFixed(2), o.want, (o.past ?? 0).toFixed(2), o.bent ? `${o.bent.k.toFixed(3)} ${o.bent.m.toFixed(1)}` : ''].join(' ');
  const at = dryKey(p, o.isBackward); if (notes.dry.has(at)) return {}; // from there a search gets nowhere, whatever the line
  if (!notes.made.has(key)) notes.made.set(key, search(...x.slice(0, 5), { ...o, onDry: () => notes.dry.add(at) })); return notes.made.get(key);
}
function search(...x) { const found = follow(...x.slice(0, 5), { ...x[5], isOn: true }); for (const f of Object.values(found)) for (const l of f.legs) l.isSearched = true; return found; }

/** The way so far, `backM` shorter at its end, as far as it goes one way about: { legs, place, m } to begin a search from. */
function cutBack(legs, a, backM, pts) {
  const left = [...legs]; let place = a.place, by = 0;
  while (left.length && by < backM && isPushed(left.at(-1)) === isPushed(legs.at(-1))) {
    const leg = left.pop(); let i = leg.length - 1; while (i > 0 && by < backM) { by += G.gap(leg[i], leg[i - 1]); i -= 1; } place = leg[i];
    if (i > 0) { const rest = leg.slice(0, i + 1); rest.isSearched = leg.isSearched; left.push(rest); }
  }
  const near = pts.filter(z => z.m <= a.m && z.m >= a.m - by - 1).reduce((n, z) => (!n || G.gap(z, place) < G.gap(n, place) ? z : n), null);
  return { legs: left, place, m: by > 0 && near ? near.m : a.m };
}

/** As round, with a search where no circle goes: it begins BEFORE_M before the point where the jet gets stuck, on the way it came, and is done beside the line behind that point. */
function along(t, line, a0, b0, gear, notes) {
  const { row, pts, back, ms, long } = line, jet = (z) => ({ f: z.f, r: z.r, h: gear > 0 ? z.h : z.h + 180 }); let a = a0, b = b0, way = [...(a0.legs ?? [])], tail = []; const before = (legs) => bentAt(joined([...(a0.before ?? []), ...legs])), behind = () => bentAt(joined([...tail, ...(b0.legs ?? [])]), true);
  for (let n = 0; n <= DEEP; n += 1) {
    a = { ...a, bent: before(way) }; b = { ...b, bent: behind() }; const found = round(t, row, ms, a, b, gear, notes); if (found.legs) return [...way, ...found.legs, ...tail]; if (n === DEEP) return null;
    const k = found.stuck ?? row.length - 1, isLast = ms[k] >= b.m - 0.05 || !ms.some((m, i) => i > k && m < b.m - 0.05 && i < row.length - 1);
    if (isLast && b.isPlace && !(a.isPlace && !ms.some((m, i) => i < k && i && m > a.m + 0.05))) { // into its place: from there back to the line, past the last corner
      const x = searched(notes, t, back, b.place, 0, long - a.m, { isBackward: true, want: -gear, what: 'goal', bent: b.bent, past: Math.min(long - a.m, long - ms[Math.min(k, row.length - 2)]), end: { place: a.place, m: long - a.m, bent: a.bent } })[-gear]; if (!x) return null;
      if (long - x.m <= a.m + 0.05) return [...way, ...x.legs, ...tail]; b = { place: x.place, m: long - x.m }; tail = [...x.legs, ...tail]; continue;
    }
    // where it gets stuck: at a bend, or on the straight before it
    let stuck = ms[k], c = k, from = null;
    for (;;) {
      const p = pts.findLast(z => z.m <= stuck - BEFORE_M && z.m > a.m + 1 && !z.isCorner); if (!p) break;
      const up = round(t, row, ms, a, { place: jet(p), m: p.m }, gear, notes); if (up.legs) { from = { legs: [...way, ...up.legs], place: jet(p), m: p.m }; break; }
      if (c !== null && up.stuck !== null && up.stuck < c) { c = up.stuck; stuck = ms[c]; continue; } // a bend before that one
      if (c === null) break; c = null; stuck = pts.find(z => z.m > a.m && z.m <= stuck && !z.isCorner && !t.isNearRoom(jet(z)))?.m ?? a.m;
    }
    from ??= { ...cutBack(way, a, BEFORE_M - (stuck - a.m), pts), isPlace: a.isPlace };
    const x = searched(notes, t, pts, from.place, from.m, b.m, { want: gear, what: from.isPlace ? 'start' : 'bend', bent: before(from.legs), past: Math.min(b.m, stuck), end: b })[gear]; if (!x) return null;
    way = [...from.legs, ...x.legs]; if (x.m >= b.m - 0.05) return [...way, ...tail]; a = { place: x.place, m: x.m };
  }
  return null;
}

/**
 * Where on the line it turns round, picked before any bend is solved: a straight piece with room for a quarter turn to one side, a stop and a quarter turn back on to the line, clear of the bends at both its ends.
 * Of those the one where it is pushed least. { a, b: the places on the line { place, m } where it leaves it and is back, legs } or null: no piece has the room.
 */
function turnPiece(t, { row, ms }, out) {
  const flip = (p, gear) => (gear > 0 ? p : { ...p, h: p.h + 180, k: -p.k }), ks = row.slice(1).map((_, i) => i + 1); if (out > 0) ks.reverse();
  for (const k of ks) {
    const h = course(row[k - 1], row[k]), least = BEFORE_M, most = ms[k] - ms[k - 1] - BEFORE_M - 2 * TURN_M;
    for (let d = 0; d <= most - least; d += 2) for (const s of [1, -1]) {
      const at = out > 0 ? most - d : least + d, p = onward(row[k - 1], h, at), e = onward(p, h, 2 * TURN_M), stop = onward(onward(p, h, TURN_M), h + 90 * s, TURN_M);
      if (!t.scene.isFree(onward(stop, h + 90, -LONG_M), onward(stop, h + 90, LONG_M))) continue;
      const turn = (c, h0, gear) => Array.from({ length: 11 }, (_, i) => { const g = h0 + 9 * s * i; return flip({ ...pointOn(c, g), h: g, k: c.s / TURN_M }, gear); });
      const legs = [turn(beside(p, h, s, TURN_M), h, out), turn(beside(e, h, s, TURN_M), h - 90 * s, -out)]; if (![legs[0][0], legs[1][0], legs[1].at(-1)].every(x => t.isTug({ ...x, k: 0 })) || ![legs[0][0], legs[1].at(-1)].every(x => isSwept(t.isTug, x, x.k, 0)) || !isSwept(t.isTug, legs[1][0], legs[0].at(-1).k, legs[1][0].k) || !t.isNearRoom(legs[1][0]) || !legs.flat().every(t.isNearRoom) || !t.isClear(legs)) continue;
      return { a: { place: legs[0][0], m: ms[k - 1] + at }, b: { place: legs[1].at(-1), m: ms[k - 1] + at + 2 * TURN_M }, legs };
    }
  }
  return null;
}

/** The way as one: the pieces that were searched made smooth, each between its own ends. */
const smoothed = (t, legs) => joined(legs.reduce((all, l, i) => { if (!l.isSearched) return all; const one = [...all]; one[i] = t.smooth([l]).map(x => x.map(p => ({ ...p, made: 'search' }))); return isSteady(joined(one.flat())) ? one : all; }, legs.map(l => [l.isSearched ? l.map(p => ({ ...p, made: 'search' })) : l])).flat()); // `made`: for the page that shows it

const told = (x) => { delete x.notes.known; delete x.notes.sure; delete x.notes.made; delete x.notes.dry; return x; };

function byCircles(q, t) {
  const notes = { known: { 1: new Map(), '-1': new Map() }, sure: { 1: new Set(), '-1': new Set() }, made: new Map(), dry: new Set(), pieces: 0, predicted: 0, tried: 0, lines: 0, turned: 0, isWhole: false, why: '', fails: {} }; Object.assign(t, { from: q.from, to: q.to, scene: sceneOf(q, TYPES[q.type].halfWidthM + SPARE_M) }); let shown = null;
  for (const line of linesOf(q)) {
    if (notes.lines >= LINES) break; notes.lines += 1; shown ??= line;
    const { row } = line, pts = pointsOf(row), long = pts.at(-1).m, back = pts.map(p => ({ ...p, h: p.h + 180, m: long - p.m })).reverse(), ms = row.map((_, k) => (k ? pts.findLast(p => p.k === k).m : 0)), all = { row, pts, back, ms, long };
    const [g0, g1] = [[q.from, pts[0].h], [q.to, pts.at(-1).h]].map(([e, h]) => (Math.abs(bendOf(e.h, h)) < 90 ? 1 : -1));
    if (g0 !== g1) {
      const turn = turnPiece(t, all, g0), start = { place: q.from, m: 0, isPlace: true }, goal = { place: q.to, m: long, isPlace: true };
      if (turn) { notes.pieces += 1; const before = along(t, all, start, { ...turn.a, legs: turn.legs }, g0, notes), after = before && along(t, all, { ...turn.b, before: turn.legs }, goal, g1, notes); if (after) { notes.turned = notes.predicted = 1; return told({ legs: smoothed(t, [...before, ...turn.legs.map(l => l.map(p => ({ ...p, made: 'turn' }))), ...after]), isSmooth: true, line, notes }); } }
    }
    const isTurned = (gear) => [[q.from, pts[0].h], [q.to, pts.at(-1).h]].map(([e, h]) => (Math.abs(bendOf(e.h, h)) < 90 ? 1 : -1) !== gear);
    for (const gear of [1, -1].sort((a, b) => isTurned(a).filter(Boolean).length - isTurned(b).filter(Boolean).length)) {
      const [out, into] = isTurned(gear); let a = { place: q.from, m: 0, isPlace: true, legs: [] }, b = { place: q.to, m: long, isPlace: true, legs: [] };
      if (out) { const x = searched(notes, t, pts, q.from, 0, long, { want: gear, what: 'startTurn' })[gear]; if (!x) continue; a = { place: x.place, m: x.m, legs: x.legs }; }
      if (into) { const x = searched(notes, t, back, q.to, 0, long, { isBackward: true, want: -gear, what: 'goalTurn' })[-gear]; if (!x) continue; b = { place: x.place, m: long - x.m, legs: x.legs }; }
      if (a.m > b.m + 0.05) continue; const mid = along(t, all, a, b, gear, notes); if (!mid) continue;
      notes.turned = out + into; return told({ legs: smoothed(t, [...mid, ...b.legs]), isSmooth: true, line, notes });
    }
  }
  if (notes.dry.has(dryKey(q.from, false)) || notes.dry.has(dryKey(q.to, true))) return told({ legs: null, line: shown, notes: { ...notes, why: notes.dry.has(dryKey(q.from, false)) ? 'SHUT_IN_AT_START' : 'SHUT_OUT_AT_GOAL' } }); // no turn got it out or in, and no search
  const whole = byLine(q, t); return told({ ...whole, notes: { ...whole.notes, ...notes, isWhole: true } });
}

module.exports = { byCircles, circlesAt };
