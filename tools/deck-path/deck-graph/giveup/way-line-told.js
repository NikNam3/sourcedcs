'use strict';

// The line of a way, cheaply: straight pieces as wide as the jet and a metre more, from its place to the other. A hint for the way, not the way (way-bend.js). Pure.
//   linesOf(q)   yields { row: [{ f, r }], cost, isTight, stubs: [bool, bool] } the first, then those past one block on its other side, the cheapest first; stubs: the first or last piece is straight out of its place
// A corner is put on everybody the line hits and moved out to the shorter side until there is room. The jet itself, at its place and at the other, comes first: its two sides are ahead and back.
// Then each aircraft the line hits from there (and the island, and the edge), from both ends inwards, square to the straight line, and as much farther as nose and tail swing out in the turn.
// Those with no room for the jet between them are one block: all of it is passed on one side. Where a piece hits somebody after that, he gets a corner too.
// Where that comes to nothing the jet's own corners go farther out; then a narrower line.
// Nothing is tried out point by point: `spanOf` says from where to where a straight line is too near an outline, for a piece and for a corner that is moved.

const G = require(process.env.HOME + '/dev/personal/sourcedcs-crew/crc-sync/src/flight/ship/deck/geometry.js');
const { TYPES } = require(process.env.HOME + '/dev/personal/sourcedcs-crew/crc-sync/src/flight/ship/deck/types.js');
const { trueFrom, WHOLE } = require(process.env.HOME + '/dev/personal/sourcedcs-crew/crc-sync/src/flight/ship/deck/outline.js');

const SPARE_M = 0.625, OUT_M = 75, STUB_M = 34, FARTHER_M = 3, ROUNDS = 80, PER_DEG = 0.15;   // to each side; moved out at most; its own corner at most, and so much farther at a time; corners moved at most; a degree in metres
const TURN_M = 7, SWUNG_DEG = 45, MORE_M = 8;   // the tightest turn; turned so far nose and tail are all the way out; room for the turn at most
const SIDEWAYS = 2, GRAZE_M = 1, SLOT_M = 6, STEEP_DEG = 45, NEAR_M = 6, SLACK_M = 0.05, NARROWER = Object.freeze([1, 0.8, 0.6]); // let pass; between two; across the straight line; his own corner; -; where there is no line, one for a narrower jet

const rad = (d) => d * Math.PI / 180;
const course = (a, b) => Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI;
const bendOf = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
const onward = (p, h, m) => ({ f: p.f + m * Math.cos(rad(h)), r: p.r + m * Math.sin(rad(h)) });

const edges = new WeakMap(); // plan -> its edges as numbers, the hull's and the island's
const edgesOf = (plan) => { if (!edges.has(plan)) edges.set(plan, [plan.hull, plan.island].map(o => Float64Array.from(o.flatMap(([f, r], i) => { const [x, y] = o[(i + 1) % o.length], u = x - f, v = y - r; return [f, r, u, v, 1 / (u * u + v * v)]; })))); return edges.get(plan); };
/** Metres from a point to an outline, and whether it is in it. */
function toOutline(e, f, r) {
  let least = Infinity, isIn = false;
  for (let i = 0; i < e.length; i += 5) {
    const x = f - e[i], y = r - e[i + 1], u = e[i + 2], v = e[i + 3]; let t = (x * u + y * v) * e[i + 4]; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const a = x - t * u, b = y - t * v, m = a * a + b * b; if (m < least) least = m;
    if ((y < 0) !== (y - v < 0) && x < u * y / v) isIn = !isIn;
  }
  return isIn ? Math.sqrt(least) : -Math.sqrt(least);
}
/** Metres to the edge of the deck or to the island, negative off the deck. */
const toEdge = (plan, p) => { const [hull, island] = edgesOf(plan), out = toOutline(hull, p.f, p.r), wall = -toOutline(island, p.f, p.r); return out < wall ? out : wall; };

/** Metres free round a point: to the nearest aircraft or the edge, `most` at most. */
function freeAt({ plan, others }, p, most) {
  let least = Math.min(most, toEdge(plan, p)); if (least < 0) return -1;
  for (const o of others) if (Math.abs(o.f - p.f) < 11 + least && Math.abs(o.r - p.r) < 11 + least) { const m = trueFrom(o, p, least); if (m < least) least = m; }
  return least;
}

/** An outline as edges: [f, r, along f, along r, long, …], round its middle so far. */
function shapeOf(who, points, isRing = true) {
  const n = points.length, e = new Float64Array((isRing ? n : n - 1) * 5); let f = 0, r = 0, reach = 0;
  for (const p of points) { f += p[0] / n; r += p[1] / n; } for (const p of points) reach = Math.max(reach, Math.hypot(p[0] - f, p[1] - r));
  for (let i = 0; i < e.length / 5; i += 1) { const [a, b] = points[i], [c, d] = points[(i + 1) % n], m = Math.hypot(c - a, d - b) || 1e-9; e.set([a, b, (c - a) / m, (d - b) / m, m], i * 5); }
  return { who, f, r, reach, e };
}
const types = new Map(); // a type -> its shape at 0, 0, nose ahead: only turned and moved for each of them
function typeShape(type) {
  if (!types.has(type)) { const half = WHOLE[type] ?? WHOLE.F14, n = half.length / 2; types.set(type, shapeOf(null, [...half.slice(0, n), ...half.slice(n).reverse()])); }
  return types.get(type);
}
const jets = new WeakMap(); // an aircraft -> its shape there
function jetShape(o, who) {
  const known = jets.get(o), h = o.h ?? 0; if (known && known.at === o.f && known.on === o.r && known.h === h && known.type === o.type && known.who === who) return known;
  const c = Math.cos(rad(h)), v = Math.sin(rad(h)), its = typeShape(o.type), from = its.e, e = new Float64Array(from.length);
  for (let i = 0; i < e.length; i += 5) { const x = from[i], y = from[i + 1], a = from[i + 2], b = from[i + 3]; e[i] = o.f + x * c - y * v; e[i + 1] = o.r + x * v + y * c; e[i + 2] = a * c - b * v; e[i + 3] = a * v + b * c; e[i + 4] = from[i + 4]; }
  const shape = { who, f: o.f + its.f * c - its.r * v, r: o.r + its.f * v + its.r * c, reach: its.reach, e, at: o.f, on: o.r, h, type: o.type, narrow: new Map() }; jets.set(o, shape); return shape;
}
const decks = new WeakMap(); // plan -> the island, and each edge of the hull
const deckShapes = (plan) => { if (!decks.has(plan)) decks.set(plan, [shapeOf('ISLAND', plan.island), ...plan.hull.map((p, i) => shapeOf('EDGE', [p, plan.hull[(i + 1) % plan.hull.length]], false))]); return decks.get(plan); };

let t0 = 0, t1 = 0; // what spanOf found
/** From where to where, in metres from f, r along the direction u, v, a line is nearer than m to a shape; false: nowhere. */
function spanOf({ f: mf, r: mr, reach, e }, f, r, u, v, m, most = Infinity) {
  const x = mf - f, y = mr - r, off = x * v - y * u, far = reach + m; if (off > far || off < -far) return false;
  const on = x * u + y * v; if (on < -far || on > most + far) return false;
  t0 = Infinity; t1 = -Infinity; const mm = m * m;
  for (let i = 0; i < e.length; i += 5) {
    const a = f - e[i], b = r - e[i + 1], eu = e[i + 2], ev = e[i + 3], long = e[i + 4], o0 = a * v - b * u, o1 = o0 - long * (eu * v - ev * u); // how far to the side its two ends are
    if ((o0 >= m && o1 >= m) || (o0 <= -m && o1 <= -m)) continue;
    const h0 = -(a * u + b * v), h1 = h0 + long * (eu * u + ev * v); if ((h0 < h1 ? h0 : h1) - m >= t0 && (h0 > h1 ? h0 : h1) + m <= t1) continue; // it adds nothing to what is found
    for (let k = 0; k < (e.length === 5 ? 2 : 1); k += 1) { // its corners; an edge alone has two
      const cf = a - k * long * eu, cr = b - k * long * ev, h = cf * u + cr * v, d = h * h - cf * cf - cr * cr + mm; if (d > 0) { const w = Math.sqrt(d); if (-h - w < t0) t0 = -h - w; if (-h + w > t1) t1 = -h + w; }
    }
    const nn = a * ev - b * eu, nd = u * ev - v * eu, ln = a * eu + b * ev, ld = u * eu + v * ev; // across the edge, and along it
    let from = -Infinity, to = Infinity;
    if (Math.abs(nd) < 1e-9) { if (Math.abs(nn) >= m) continue; } else { const p = (-m - nn) / nd, q = (m - nn) / nd; from = Math.min(p, q); to = Math.max(p, q); }
    if (Math.abs(ld) < 1e-9) { if (ln < 0 || ln > long) continue; } else { const p = -ln / ld, q = (long - ln) / ld; from = Math.max(from, Math.min(p, q)); to = Math.min(to, Math.max(p, q)); }
    if (from < to) { if (from < t0) t0 = from; if (to > t1) t1 = to; }
  }
  return t0 < t1;
}

/** Metres from a point to a shape's edges. */
function farOf({ e }, p) { let least = Infinity; for (let i = 0; i < e.length; i += 5) { const x = p.f - e[i], y = p.r - e[i + 1]; let t = x * e[i + 2] + y * e[i + 3]; t = t < 0 ? 0 : t > e[i + 4] ? e[i + 4] : t; least = Math.min(least, (x - t * e[i + 2]) ** 2 + (y - t * e[i + 3]) ** 2); } return Math.sqrt(least); }

/** The numbers of those a straight line may be too near to, in `found`; how many: from f, r along u, v, so far. */
const found = new Int32Array(512);
function along(rough, f, r, u, v, m, most) {
  let n = 0;
  for (let i = 0, k = 0; k < rough.length; i += 1, k += 3) { const x = rough[k] - f, y = rough[k + 1] - r, far = rough[k + 2] + m, off = x * v - y * u; if (off > far || off < -far) continue; const on = x * u + y * v; if (on < -far || on > most + far) continue; found[n] = i; n += 1; }
  return n;
}

/** Everything in the way on one deck, for a jet that needs `half` to each side. */
function sceneOf(q, half) {
  const all = [...q.others.map((o, i) => jetShape(o, o.id ?? i)), ...deckShapes(q.plan)], n = q.others.length, rough = Float64Array.from(all.flatMap(s => [s.f, s.r, s.reach])), block = Array.from({ length: n }, (_, i) => i), top = (i) => { while (block[i] !== i) i = block[i]; return i; };
  const isDeck = (p) => toOutline(edgesOf(q.plan)[0], p.f, p.r) > 0;
  // no room between two: one block, but where it stands or will stand between them
  const isThrough = (a, b) => [q.from, q.to].some(e => { const x = b.f - a.f, y = b.r - a.r, t = Math.max(0, Math.min(1, ((e.f - a.f) * x + (e.r - a.r) * y) / (x * x + y * y))); return Math.hypot(a.f + x * t - e.f, a.r + y * t - e.r) < SLOT_M; });
  const isNarrow = (a, b) => {
    for (let n = 0; n < 2; n += 1) { const s = n ? b : a, o = n ? a : b, m = 2 * half, far = (o.reach + m) ** 2;
      for (let i = 0; i < s.e.length; i += 5) { const f = s.e[i], r = s.e[i + 1]; if ((f - o.f) ** 2 + (r - o.r) ** 2 > far) continue;
        for (let k = 0; k < o.e.length; k += 5) { const x = f - o.e[k], y = r - o.e[k + 1], u = o.e[k + 2], v = o.e[k + 3], c = x * v - y * u; if (c > m || c < -m) continue; let t = x * u + y * v; t = t < 0 ? 0 : t > o.e[k + 4] ? o.e[k + 4] : t; if ((x - t * u) ** 2 + (y - t * v) ** 2 < m * m) return true; } } }
    return false;
  };
  const isNarrowOnce = (a, b) => { let its = a.narrow.get(b); if (its?.half !== half) { its = { half, is: isNarrow(a, b) }; a.narrow.set(b, its); } return its.is; };
  for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) { const a = all[i], b = all[j], m = a.reach + b.reach + 2 * half; if ((a.f - b.f) ** 2 + (a.r - b.r) ** 2 < m * m && top(i) !== top(j) && !isThrough(q.others[i], q.others[j]) && isNarrowOnce(a, b)) block[top(j)] = top(i); }
  const blocks = new Map(q.others.map((o, i) => [o.id ?? i, top(i)])), blockOf = (who) => blocks.get(who) ?? who, members = new Map(); all.forEach((s, i) => { if (i < n) members.set(top(i), [...members.get(top(i)) ?? [], s]); });
  /** Everybody a piece is too near to, in the order he comes, with the middle of where it is. */
  function crossed(x, y, m = half - SLACK_M) {
    const long = G.gap(x, y), out = []; if (long < SLACK_M) return out; const u = (y.f - x.f) / long, v = (y.r - x.r) / long;
    const near = along(rough, x.f, x.r, u, v, m, long); for (let k = 0; k < near; k += 1) { const s = all[found[k]]; if (spanOf(s, x.f, x.r, u, v, m, long) && t1 > SLACK_M && t0 < long - SLACK_M) { const a = Math.max(0, t0), b = Math.min(long, t1), t = (a + b) / 2; out.push({ f: x.f + u * t, r: x.r + v * t, t, who: s.who }); } }
    return out.length > 1 ? out.sort((a, b) => a.t - b.t) : out;
  }
  /** From p so far in a direction until there is room on the deck, behind the last of `mine`: { m, next: how far there is room then }, null: nowhere. */
  function outTo(p, h, mine, most = OUT_M) {
    const u = Math.cos(rad(h)), v = Math.sin(rad(h)), spans = []; let m = 0;
    const near = along(rough, p.f, p.r, u, v, half, most + 2 * MORE_M); for (let k = 0; k < near; k += 1) { const s = all[found[k]]; if (!spanOf(s, p.f, p.r, u, v, half, most + 2 * MORE_M) || t1 <= 0) continue; spans.push([t0, t1]); if (t1 > m && mine.includes(s)) m = t1; }
    if (spans.length > 1) spans.sort((a, b) => a[0] - b[0]);
    for (const [from, to] of spans) { if (from > m + SLACK_M) { if (isDeck({ f: p.f + u * m, r: p.r + v * m })) return m > most ? null : { m, next: from }; } if (to > m) m = to; }
    return m <= most && isDeck({ f: p.f + u * m, r: p.r + v * m }) ? { m, next: Infinity } : null;
  }
  /** Whether a jet that needs `own` to each side can go straight from its place e to p: nobody comes nearer than that, or than he is at the place already. */
  const isOutOf = (e, p, own) => { const long = G.gap(e, p), u = (p.f - e.f) / long, v = (p.r - e.r) / long; const near = along(rough, e.f, e.r, u, v, own, long); for (let k = 0; k < near; k += 1) { const s = all[found[k]]; if (spanOf(s, e.f, e.r, u, v, Math.min(own, farOf(s, e)) - SLACK_M, long) && t1 >= SLACK_M && t0 <= long - SLACK_M) return false; } return true; };
  /** How far it can go straight from its place e that way before it is too near to somebody, by the same measure; 0: not on to the deck. */
  const roomFrom = (e, way, own, most) => { const u = Math.cos(rad(way)), v = Math.sin(rad(way)); let m = most; const near = along(rough, e.f, e.r, u, v, own, most); for (let k = 0; k < near; k += 1) { const s = all[found[k]]; if (spanOf(s, e.f, e.r, u, v, Math.min(own, farOf(s, e)) - SLACK_M, most) && t1 >= SLACK_M && t0 < m) m = Math.max(0, t0); } return isDeck(onward(e, way, m)) ? m : 0; };
  /** Who covers the points out of p that way, metre by metre, as long as it is on the deck: all of them would have to go for a corner there. */
  const coverOf = (p, h, most, isOwn) => { const u = Math.cos(rad(h)), v = Math.sin(rad(h)), its = []; for (const s of all) if (spanOf(s, p.f, p.r, u, v, isOwn ? Math.min(half, farOf(s, p)) - SLACK_M : half, most) && t1 > 0) its.push([s.who, t0, t1]); const out = []; for (let m = 0; m <= most && isDeck({ f: p.f + u * m, r: p.r + v * m }); m += 0.5) out.push(its.filter(([, a, b]) => (isOwn ? a < m : a < m && m < b)).map(x => x[0])); return out; };
  return { half, coverOf, crossed, isOutOf, roomFrom, outTo, blockOf, membersOf: (who) => members.get(blockOf(who)) ?? [], isFree: (x, y) => crossed(x, y).length === 0 };
}

const swings = new Map(); // a type -> how far nose or tail swing out past its side in the tightest turn
function swingOf(type) {
  if (!swings.has(type)) { const side = TURN_M + TYPES[type].halfWidthM, long = Math.max(...(WHOLE[type] ?? WHOLE.F14).map(([x]) => Math.abs(x))); swings.set(type, Math.hypot(side, long) - side); }
  return swings.get(type);
}
/** Metres a corner goes farther out for the jet to turn there: what the turn cuts off, and the swing of nose and tail. */
const turnRoom = (x, c, y, type) => { const deg = Math.abs(bendOf(course(x, c), course(c, y))); return TURN_M * (1 / Math.cos(rad(Math.min(150, deg)) / 2) - 1) + swingOf(type) * Math.min(1, deg / SWUNG_DEG); };

/** One line: { row, sides }, null: none; `given`: which way out of which block; `farther`: its own corners at least so far out, at its place and at the other; `sides`: how it was done. */
function lineBetween(scene, { from, to, type, others }, given = [], farther = [0, 0]) {
  const { half, crossed, outTo, isOutOf, roomFrom, blockOf, membersOf, coverOf } = scene, told = (kind, sets) => { if (!q_.told) q_.told = { kind, sets: sets.filter(a => a.every(w => w !== 'EDGE' && w !== 'ISLAND')) }; }, q_ = arguments[1], h = course(from, to), sides = new Map(given), seen = new Map();
  const own = (place, n) => ({ f: place.f, r: place.r, who: `OWN${n}`, place, least: farther[n], isNew: true }), row = [from, own(from, 0), own(to, 1), to];
  const over = (x, y) => { const its = seen.get(x) ?? seen.set(x, new Map()).get(x); if (!its.has(y)) its.set(y, crossed(x, y)); return its.get(y); }; // a piece looked at before stays as it was
  const isStraightOut = (i) => row[i - 1].place && i === row.length - 1 || row[i].place && i === 1; // from a place to its own corner: looked at when that was moved
  /** A corner goes out of the jet it belongs to (its own at an end, else the one that is hit) ahead of him, behind him or, SIDEWAYS as dear, to one of his sides. */
  const headings = new Map(others.map((o, k) => [o.id ?? k, o.h ?? 0])), waysOf = (p) => { const h0 = p.place ? p.place.h : headings.get(p.who) ?? h + 90; return [0, 180, 90, -90].map((a, k) => ({ way: h0 + a, times: k > 1 ? SIDEWAYS : 1 })); };
  const wide = half * TYPES[type].halfWidthM / (TYPES[type].halfWidthM + SPARE_M);
  function ownMoved(p, way) {
    const least = Math.max(p.least, spanOf(jetShape({ ...p.place, type }, 'OWN'), p.place.f, p.place.r, Math.cos(rad(way)), Math.sin(rad(way)), half, STUB_M) ? t1 : 0), o = outTo(onward(p.place, way, least), way, [], STUB_M - least), m = o && least + o.m; if (!o) return null;
    if (m < SLACK_M) return { ...p, m: 0 }; const c = onward(p.place, way, m); return isOutOf(p.place, c, wide) ? { ...p, ...c, m } : null;
  }
  function moved(p, x, y, way) {
    if (p.place) return ownMoved(p, way);
    const o = outTo(p, way, membersOf(p.who)); if (!o) return null;
    const c = onward(p, way, o.m); return { ...p, ...onward(c, way, Math.min(MORE_M, turnRoom(x, c, y, type), (o.next - o.m) / 2)), m: o.m };
  }
  const nameOf = (c) => (c.place ? c.who : blockOf(c.who));
  /** The way out for somebody, his whole block with him: where the farthest move is the shortest; null: no way has room. */
  function wayOut(c, x, y) {
    const its = row.filter(p => p.isNew && nameOf(p) === nameOf(c)); let best = null, least = Infinity;
    for (const { way, times } of waysOf(c)) { const m = times * its.reduce((most, p) => Math.max(most, moved(p, x, y, way)?.m ?? Infinity), 0); if (m < least) { least = m; best = way; } } return best;
  }
  /** At an end with no room for that any way: as far out as there is. */
  function asFar(p) { const [best] = waysOf(p).map(({ way, times }) => ({ way, times, m: roomFrom(p.place, way, wide, STUB_M) })).sort((a, b) => b.m / b.times - a.m / a.times); return best.m > SLACK_M && best.m >= p.least ? { ...p, ...onward(p.place, best.way, best.m), m: best.m } : null; }
  /** Every piece again: new corners where it hits somebody. true: some, false: all free, null: no way on. */
  function hitAgain() {
    let isMore = false;
    for (let i = row.length - 1; i > 0; i -= 1) {
      const more = isStraightOut(i) ? [] : over(row[i - 1], row[i]); if (!more.length) continue;
      const k = [i - 1, i].find(j => row[j].way !== undefined && !row[j].place && more.some(c => c.who === row[j].who && G.gap(c, row[j]) < NEAR_M));
      if (k !== undefined) { const c = row[k]; row[k] = { ...c, ...onward(c, c.way, 2), isNew: true }; return true; } // too near him still: that corner farther out
      const fresh = more.filter(c => row.every(x => G.gap(x, c) > 1)); if (fresh.length) { row.splice(i, 0, ...fresh.map(c => ({ ...c, isNew: true }))); isMore = true; } else { const c = crossed(row[i - 1], row[i], half - GRAZE_M); if (c.length) { told('PIECE', [c.map(x => x.who)]); return null; } }
    }
    return isMore;
  }
  for (let n = 0; n < ROUNDS; n += 1) {
    const first = row.findIndex(c => c.isNew);
    if (first < 0) { const isMore = hitAgain(); if (isMore === null) return null; if (!isMore) return { row: row.filter(c => !(c.place && c.m === 0)), sides }; continue; }
    if (q_.steps && !q_.told) q_.steps.push({ row: row.map(c => [c.f, c.r]), who: null });
    // the next one to move: from both ends inwards
    const i = n % 2 ? row.findLastIndex(c => c.isNew) : first; let k = i - 1; while (row[k].isNew) k -= 1; let l = i + 1; while (row[l].isNew) l += 1;
    const name = nameOf(row[i]), way = sides.get(name) ?? wayOut(row[i], row[k], row[l]), c = (way === null ? null : moved(row[i], row[k], row[l], way)) ?? (row[i].place ? asFar(row[i]) : null); if (!c) { const p = row[i]; const dirs = waysOf(p).map(({ way: w }) => ({ way: w, cover: coverOf(p.place ?? p, w, p.place ? STUB_M : OUT_M, Boolean(p.place)) })), isFirst = !q_.told; told(p.place ? 'OWN' : 'CORNER', dirs.flatMap(d => d.cover)); if (isFirst) q_.at = { f: (p.place ?? p).f, r: (p.place ?? p).r, who: p.who, dirs }; return null; }
    if (c.m > 0 && way !== null) sides.set(name, way); row[i] = { ...c, isNew: false, way: c.m > 0 ? way ?? undefined : row[i].way }; if (q_.steps && !q_.told) Object.assign(q_.steps.at(-1), { who: row[i].who, i, to: [c.f, c.r] });
  }
  told('ROUNDS', []);  return null;
}

/** Without the corners it can do without. */
function pulled({ isFree }, row) { const out = row.slice(); for (let i = 1; i < out.length - 1;) { if (isFree(out[i - 1], out[i + 1])) out.splice(i, 1); else i += 1; } return out; }

function* linesOf(q) {
  const { from, to, type } = q, known = new Set(); const all = [], others = []; // others: past one of the blocks on its other side
  const costOf = (row) => {
    let m = 0, turning = 0; for (let i = 1; i < row.length; i += 1) { m += G.gap(row[i - 1], row[i]); if (i > 1) turning += Math.abs(bendOf(course(row[i - 2], row[i - 1]), course(row[i - 1], row[i]))); }
    const out = [[from.h, course(row[0], row[1])], [to.h, course(row.at(-2), row.at(-1))]].map(([h, c]) => Math.min(Math.abs(bendOf(h, c)), Math.abs(bendOf(h + 180, c)))); // the nose or the tail ahead
    return m + (turning + out[0] + out[1]) * PER_DEG;
  };
  for (const part of NARROWER) {
    const scene = sceneOf(q, (TYPES[type].halfWidthM + SPARE_M) * part);
    const take = (given, farther) => {
      const x = lineBetween(scene, q, given, farther); if (!x) return null;
      const a = x.row[1].place ? 1 : 0, b = x.row.at(-2).place ? 1 : 0, row = [...x.row.slice(0, a), ...pulled(scene, x.row.slice(a, x.row.length - b)), ...x.row.slice(x.row.length - b)].map(({ f, r }) => ({ f, r })), key = row.map(p => `${Math.round(p.f)},${Math.round(p.r)}`).join();
      if (!known.has(key)) { known.add(key); all.push({ row, isTight: part < 1, cost: costOf(row), stubs: [!!a, !!b] }); } return x;
    };
    let first = take(); for (let m = FARTHER_M; !first && m < STUB_M; m += FARTHER_M) first = take([], [0, m]) ?? take([], [m, 0]) ?? take([], [m, m]);
    if (first) for (const [who, way] of first.sides) others.push(() => take([[who, way + 180]]));
    if (all.length || q.isWide) break;
  }
  yield* all.splice(0).sort((x, y) => x.cost - y.cost);
  for (const other of others) other(); // only when none of those did
  yield* all.sort((x, y) => x.cost - y.cost);
}

module.exports = { linesOf, sceneOf, freeAt, course, bendOf, onward };
