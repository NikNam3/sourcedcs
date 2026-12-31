'use strict';

// The line of a way, cheaply: straight pieces as wide as the jet and a metre more, from its place to the other, with a corner where an aircraft stands on it. Pure.
//   linesOf(q, isRoom)   yields { row: [{ f, r }], out, into } the cheapest first; `out`, `into`: 1 the nose ahead, -1 the tail, as it leaves and as it arrives
// It leaves its place the way its nose or its tail points and arrives so too, straight for some metres: all four are tried, and both sides of whoever stands in the way.
// The sharper a corner the more room it should have, from the edge too. Out one way and in the other: it turns round once, dear or cheap by the sharpest corner (way-bend.js says where).

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { fromOutline } = require('./outline.js');

const SPARE_M = 0.5, LOOK_M = 1.5, OUT_M = 70, STUBS_M = Object.freeze([4, 8, 14, 22, 32]), BY_STUB_M = 3; // to each side; along the line; moved out at most; straight from a place; not looked at so near a stub's end
const MOST = 400, CORNERS = 9, APART_M = 5, BEND_M = 10, PER_DEG = 0.15, PUSHED = 1.6, STOP_M = 8;       // lines looked at; corners; room more at a corner of 180 degrees; what counts as longer, as in way.js

const rad = (d) => d * Math.PI / 180;
const course = (a, b) => Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI;
const bendOf = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
const onward = (p, h, m) => ({ f: p.f + m * Math.cos(rad(h)), r: p.r + m * Math.sin(rad(h)) });

/** Metres free round a point: to the nearest aircraft or the edge, `most` at most. */
const freeAt = ({ plan, others }, p, most) => (G.isOnDeck(plan, p) ? others.reduce((least, o) => (Math.abs(o.f - p.f) < 11 + least && Math.abs(o.r - p.r) < 11 + least ? Math.min(least, fromOutline(o, p)) : least), Math.min(most, G.toEdge(plan.hull, p), G.toEdge(plan.island, p))) : -1);

function costOf(row, out, into) {
  let m = 0, turning = 0, sharpest = 0;
  for (let i = 1; i < row.length; i += 1) { m += G.gap(row[i - 1], row[i]); if (i > 1) { const by = Math.abs(bendOf(course(row[i - 2], row[i - 1]), course(row[i - 1], row[i]))); turning += by; sharpest = Math.max(sharpest, by); } }
  return out === into ? m * (out > 0 ? 1 : PUSHED) + turning * PER_DEG : m + (turning + 180 - 2 * sharpest) * PER_DEG + STOP_M;
}

function* linesOf(q, isRoom) {
  const { from, to, type, others } = q, half = TYPES[type].halfWidthM + SPARE_M, known = new Map(), open = [];
  const blockerAt = (p) => others.find(o => Math.abs(o.f - p.f) < 11 + half && Math.abs(o.r - p.r) < 11 + half && fromOutline(o, p) < half) ?? (freeAt({ ...q, others: [] }, p, half) < half ? 'EDGE' : null);
  function hitOn(a, b, skipA, skipB) { // the first thing on a piece, and the middle of where it is
    const key = `${a.f.toFixed(1)},${a.r.toFixed(1)},${b.f.toFixed(1)},${b.r.toFixed(1)}`; if (known.has(key)) return known.get(key);
    const long = G.gap(a, b), n = Math.ceil(long / LOOK_M), on = []; let who = null;
    for (let i = 1; i < n; i += 1) { const m = long * i / n; if (m < skipA || long - m < skipB) continue; const p = { f: a.f + (b.f - a.f) * i / n, r: a.r + (b.r - a.r) * i / n }, o = blockerAt(p); if (who && o !== who) break; if (o) { who = o; on.push(p); } }
    const hit = who && { p: on[on.length >> 1] }; known.set(key, hit); return hit;
  }
  function beside(p, a, b, side) { // moved out to one side: the first place with the room its corner needs, else where most of it is
    const h = course(a, b) + 90 * side; let best = null;
    for (let m = LOOK_M; m <= OUT_M; m += LOOK_M) {
      const x = onward(p, h, m), need = half + BEND_M * Math.sin(rad(Math.abs(bendOf(course(a, x), course(x, b)))) / 2), has = freeAt(q, x, need);
      if (has < half) { if (best) break; continue; }
      if (!best || has / need > best.share) best = { x, share: has / need }; if (has >= need) break;
    }
    return best?.x ?? null;
  }
  /** Straight ahead or back from a place, as far as there is room: the ends of the stubs. */
  const stubs = (p, h) => { let free = 0; while (free < STUBS_M.at(-1) && isRoom({ ...onward(p, h, free + 1), h: p.h })) free += 1; const all = STUBS_M.filter(m => m <= free); return all.length ? all.map(m => onward(p, h, m)) : []; };
  for (const out of [1, -1]) for (const a of stubs(from, from.h + (out > 0 ? 0 : 180))) for (const into of [1, -1]) for (const b of stubs(to, to.h + (into > 0 ? 180 : 0))) { const row = [from, a, b, to]; open.push({ row, out, into, cost: costOf(row, out, into) }); }
  for (let n = 0; n < MOST && open.length; n += 1) {
    let k = 0; for (let i = 1; i < open.length; i += 1) if (open[i].cost < open[k].cost) k = i;
    const [{ row, out, into, cost }] = open.splice(k, 1), last = row.length - 2;
    let i = 2, hit = null; while (i <= last && !(hit = hitOn(row[i - 1], row[i], i === 2 ? BY_STUB_M : 0, i === last ? BY_STUB_M : 0))) i += 1;
    if (!hit) { yield { row: row.map(({ f, r }) => ({ f, r })), out, into, cost, looks: n + 1 }; continue; }
    if (row.length > CORNERS + 2) continue;
    for (const side of [1, -1]) { const x = beside(hit.p, row[i - 1], row[i], side); if (x && row.every(c => G.gap(c, x) > APART_M)) { const next = [...row.slice(0, i), x, ...row.slice(i)]; open.push({ row: next, out, into, cost: costOf(next, out, into) }); } }
  }
}

module.exports = { linesOf, freeAt, course, bendOf, onward };
