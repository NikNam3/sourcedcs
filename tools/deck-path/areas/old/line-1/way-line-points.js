'use strict';

// The line of a way, cheaply: straight pieces as wide as the jet and a metre more, from its place to the other. A hint for the way, not the way (way-bend.js). Pure.
//   linesOf(q)   yields { row: [{ f, r }], cost, isTight, stubs: [bool, bool] } the cheapest first; stubs: the first or last piece is straight out of its place
// A corner is put on each aircraft (and the island, and the edge) the straight line crosses; then from both ends inwards each is moved out to the nearer side, square to the straight line, until there is room.
// Those with no room for it between them are one block: all of it is passed on one side, the one where the farthest move is the shorter.
// Where a piece crosses somebody after that he gets a corner too, on the side he is passed on already. Out of a narrow place it first goes straight on, by the nose or the tail.

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { trueFrom, trueGap } = require('./outline.js');

const SPARE_M = 0.5, LOOK_M = 1, STEP_M = 1, OUT_M = 75, STUB_M = 34, STUB_ROOM_M = 1.5, ROUNDS = 40, MORE_M = 8, BEND_M = 10, PER_DEG = 0.15; // to each side; along the line; moved by; at most; straight out at most, with so much room; corners put at most; farther for a sharp corner's room; that room; a degree in metres

const FAR_M = 40; // room is not looked at farther: so far it can go on at once
const CLEAR_M = 18; // so far out it is past those beside it
const GRAZE_M = 1, SLOT_M = 6, STEEP_DEG = 45, NEAR_M = 6, WHYNOT = (w) => { if (globalThis.NL) globalThis.NL[w] = (globalThis.NL[w] ?? 0) + 1; };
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

/** Where the line can begin: the place itself when there is room round it, else straight on from it, by the nose and by the tail. */
function beginsAt(q, e, half) {
  if (freeAt(q, e, half) >= half) return [e];
  return [e.h, e.h + 180].flatMap(h => { for (let m = 2; m <= STUB_M; m += 1) { const p = onward(e, h, m), has = freeAt(q, p, half); if (has >= half) return [{ ...p, isStub: true }]; if (m > 8 && has < STUB_ROOM_M) return []; } return []; });
}

/** Whether two stand nearer to each other than that. */
const isNarrow = (a, b, m) => trueGap(a, b, m) < m;

/** Who belongs together because the jet does not fit between them: id to block. */
function blocksOf(q, half, places) {
  const isThrough = (x, y) => places.some(e => { const m = G.gap(x, y), t = Math.max(0, Math.min(1, ((e.f - x.f) * (y.f - x.f) + (e.r - x.r) * (y.r - x.r)) / (m * m))); return Math.hypot(x.f + (y.f - x.f) * t - e.f, x.r + (y.r - x.r) * t - e.r) < SLOT_M; }); // it stands or will stand between these two: they are passed on either side
  const { others } = q, block = others.map((_, i) => i), top = (i) => (block[i] === i ? i : top(block[i]));
  for (let i = 0; i < others.length; i += 1) for (let j = i + 1; j < others.length; j += 1) if (top(i) !== top(j) && G.gap(others[i], others[j]) < 22 + half * 2 && !isThrough(others[i], others[j]) && isNarrow(others[i], others[j], half * 2)) block[top(j)] = top(i);
  return new Map(others.map((o, i) => [o.id ?? i, top(i)]));
}

/** One line between two places with room: { mid: [corners], sides, isTight }; `sides`: on which side who is passed, given or found. */
function lineBetween(q, half, a, b, given, blocks) {
  const blockOf = (who) => blocks.get(who) ?? who, members = (who) => q.others.filter((o, i) => blockOf(o.id ?? i) === blockOf(who));
  const h = course(a, b), along = (p) => (p.f - a.f) * Math.cos(rad(h)) + (p.r - a.r) * Math.sin(rad(h)), sides = new Map(given), row = [a, b]; let isTight = false;
  const deck = { ...q, others: [] };
  /** Who is nearer than half to a point: the nearest; else how far on nobody can be. */
  const lookAt = (p) => {
    let least = freeAt(deck, p, FAR_M), who = least < half - 0.05 ? (-toOutline(edgesOf(q.plan)[1], p.f, p.r) < half ? 'ISLAND' : 'EDGE') : null;
    for (let i = 0; i < q.others.length; i += 1) { const o = q.others[i]; if (Math.abs(o.f - p.f) >= 11 + least || Math.abs(o.r - p.r) >= 11 + least) continue; const m = trueFrom(o, p, least); if (m < least) { least = m; if (m < half - 0.05) who = o.id ?? i; } }
    return { who, onM: Math.max(1, Math.floor((least - half) / LOOK_M)) };
  };
  /** Everybody a piece crosses, with the middle of where it does. */
  const crossed = (x, y) => { // a piece looked at before stays as it was
    if (row.some(c => c.isTight)) return crossedBy(x, y);
    const its = seen.get(x) ?? seen.set(x, new Map()).get(x); if (!its.has(y)) its.set(y, crossedBy(x, y)); return its.get(y);
  };
  const seen = new Map(), crossedBy = (x, y) => { const n = Math.ceil(G.gap(x, y) / LOOK_M), out = []; for (let i = 1, on = 1; i < n; i += on) { const p = { f: x.f + (y.f - x.f) * i / n, r: x.r + (y.r - x.r) * i / n }; on = 1; if (row.some(c => c.isTight && G.gap(c, p) < half * 2)) continue; const { who, onM } = lookAt(p); on = onM; if (who === null) continue; if (out.at(-1)?.who === who && out.at(-1).i === i - 1) { out.at(-1).at.push(p); out.at(-1).i = i; } else out.push({ who, i, at: [p] }); } return out.map(({ who, at }) => ({ ...at[at.length >> 1], who })); };
  /** Moved out to one side until there is room, a sharp corner somewhat farther for more. */
  const outOf = (x, y) => (Math.abs(bendOf(h, course(x, y))) > STEEP_DEG ? course(x, y) : h) + 90; // square to the straight line, to the piece where that runs across it
  function moved(p, x, y, side) {
    const to = outOf(x, y) + (side > 0 ? 0 : 180);
    let first = null, best = null, most = null, begin = 0; const mine = members(p.who);
    if (mine.length) for (let m = OUT_M; m > 0;) { const c = onward(p, to, m), has = mine.reduce((least, o) => (Math.abs(o.f - c.f) < 11 + least && Math.abs(o.r - c.r) < 11 + least ? Math.min(least, trueFrom(o, c, least)) : least), FAR_M); if (has < half) { begin = m; break; } m -= Math.max(1, Math.floor(has - half)); } // behind the last of the block, not into a hole in it
    for (let m = begin, on = STEP_M; m <= OUT_M && !(first !== null && m > first + MORE_M); m += on) {
      const c = onward(p, to, m), need = half + BEND_M * Math.sin(rad(Math.abs(bendOf(course(x, c), course(c, y)))) / 2), has = freeAt(q, c, need);
      on = STEP_M; if (has < half) { on = Math.max(1, Math.ceil(half - has)); if (first !== null) break; if (!most || has > most.has) most = { ...c, who: p.who, has, m, isTight: true }; continue; }
      first ??= m; if (!best || has / need > best.share + 0.02) best = { ...c, who: p.who, m, share: has / need }; if (has >= need) break;
    }
    return best ?? most;
  }
  /** The side a block is passed on: every one of it that is crossed can be moved out there, and the farthest move is the shorter. */
  function sideOf(who, now, x, y) {
    const its = now.filter(c => c.isNew && blockOf(c.who) === blockOf(who)), worst = [1, -1].map(side => ({ side, m: Math.max(...its.map(c => { const z = moved(c, x, y, side); return !z || z.isTight ? 1000 - (z?.has ?? 0) : z.m; })) })).sort((u, v) => u.m - v.m); return worst[0].side;
  }
  row.splice(1, 0, ...crossed(a, b).map(c => ({ ...c, isNew: true })));
  for (let n = 0; n < ROUNDS; n += 1) {
    // the next one to move: from both ends inwards
    const open = row.map((c, i) => (c.isNew ? i : -1)).filter(i => i > 0);
    if (!open.length) {
      let added = false;
      for (let i = row.length - 1; i > 0; i -= 1) { const more = crossed(row[i - 1], row[i]), k = more.length ? [i - 1, i].find(j => row[j].side && more.some(c => c.who === row[j].who && G.gap(c, row[j]) < NEAR_M)) : undefined;
        if (k !== undefined) { const { side, who } = row[k]; row[k] = { ...onward(row[k], outOf(row[i - 1], row[i]) + (side > 0 ? 0 : 180), 2), who, side, isNew: true }; added = true; break; } // too near him still: that corner farther out
        const fresh = more.filter(c => row.every(x => G.gap(x, c) > 1)); if (fresh.length) { row.splice(i, 0, ...fresh.map(c => ({ ...c, isNew: true }))); added = true; } else if (more.some(c => freeAt(q, c, half) < half - GRAZE_M)) { WHYNOT('grazes'); return null; } }
      if (!added) return { mid: row.slice(1, -1), sides, isTight: row.some(c => c.isTight) };
      continue;
    }
    const i = n % 2 ? open.at(-1) : open[0], x = row.slice(0, i).findLast(c => !c.isNew), y = row.slice(i + 1).find(c => !c.isNew), known = sides.get(blockOf(row[i].who)) ?? sideOf(row[i].who, row, x, y), two = (known ? [known] : [1, -1]).map(side => ({ side, c: moved(row[i], x, y, side) })).filter(z => z.c);
    if (!two.length) { WHYNOT('nowhere'); return null; }
    two.sort((u, v) => !!u.c.isTight - !!v.c.isTight || (u.c.isTight ? v.c.has - u.c.has : u.c.m - v.c.m)); const { side, c } = two[0]; if (c.m > 0) sides.set(blockOf(row[i].who), side);
    row[i] = { ...c, side: c.m > 0 || row[i].side ? side : 0 }; isTight ||= !!c.isTight;
  }
  WHYNOT('rounds'); return null;
}

/** Without the corners it can do without. */
function pulled(q, half, row) {
  const isFree = (x, y) => { const n = Math.ceil(G.gap(x, y) / LOOK_M); for (let i = 1; i < n;) { const has = freeAt(q, { f: x.f + (y.f - x.f) * i / n, r: x.r + (y.r - x.r) * i / n }, FAR_M); if (has < half - 0.05) return false; i += Math.max(1, Math.floor((has - half) / LOOK_M)); } return true; };
  const out = row.slice(); for (let i = 1; i < out.length - 1;) { if (!out[i].isTight && isFree(out[i - 1], out[i + 1])) out.splice(i, 1); else i += 1; } return out;
}

function* linesOf(q) {
  const { from, to, type } = q, half = TYPES[type].halfWidthM + SPARE_M, all = [], blocks = blocksOf(q, half, [from, to]);
  const begins = beginsAt(q, from, half), ends = beginsAt(q, to, half);
  const outOf = (e) => [e.h, e.h + 180].flatMap(h => { for (let m = 1; m <= CLEAR_M; m += 1) if (freeAt(q, onward(e, h, m), half) < Math.min(half, m > 8 ? half : STUB_ROOM_M)) return []; return [{ ...onward(e, h, CLEAR_M), isStub: true }]; });
  const costOf = (row, isTight) => {
    let m = 0, turning = 0; for (let i = 1; i < row.length; i += 1) { m += G.gap(row[i - 1], row[i]); if (i > 1) turning += Math.abs(bendOf(course(row[i - 2], row[i - 1]), course(row[i - 1], row[i]))); }
    const out = [[from.h, course(row[0], row[1])], [to.h, course(row.at(-2), row.at(-1))]].map(([h, c]) => Math.min(Math.abs(bendOf(h, c)), Math.abs(bendOf(h + 180, c)))); // the nose or the tail ahead
    return m + (turning + out[0] + out[1]) * PER_DEG + (isTight ? 1000 : 0);
  };
  const between = (as, bs) => { for (const a of as) for (const b of bs) {
    const take = (given) => { const x = lineBetween(q, half, a, b, given, blocks); if (!x) return null; const inner = pulled(q, half, [a, ...x.mid, b]), row = [...(a.isStub ? [from] : []), ...inner, ...(b.isStub ? [to] : [])].map(({ f, r }) => ({ f, r })), isTight = x.isTight || !begins.length || !ends.length, key = row.map(p => `${Math.round(p.f)},${Math.round(p.r)}`).join(); if (!all.some(l => l.key === key)) all.push({ row, key, isTight, cost: costOf(row, isTight), stubs: [!!a.isStub, !!b.isStub] }); return x; };
    const x = take([]); if (x) for (const [who, side] of x.sides) take([[who, -side]]); // and past each of them on the other side
  } };
  between(begins.length ? begins : [from], ends.length ? ends : [to]);
  if (!all.some(l => !l.isTight)) between([...begins, ...outOf(from)], [...ends, ...outOf(to)]); // between two of them: straight in, from farther out
  yield* all.sort((x, y) => x.cost - y.cost);
}

module.exports = { linesOf, freeAt, course, bendOf, onward };
