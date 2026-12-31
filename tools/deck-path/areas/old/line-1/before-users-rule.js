'use strict';

// The line of a way, cheaply: straight pieces as wide as the jet and a metre more, from its place to the other, with a corner beside whoever stands on it. A hint for the way, not the way (way-bend.js). Pure.
//   linesOf(q)   yields { row: [{ f, r }], cost, isTight } the cheapest first: both sides of each that stands in the way are tried; isTight: a corner has less room than the jet is wide
// The sharper a corner the more room it should have, from the edge too; where nothing has enough, it is where most is.

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { fromOutline } = require('./outline.js');

const SPARE_M = 0.5, LOOK_M = 1.5, OUT_M = 70, AT_END_M = 12, MOST = 150, CORNERS = 8, APART_M = 5; // to each side; along the line; moved out at most; not looked at so near an end; lines looked at; corners; so far apart
const TIGHT_M = 1000; // a line through a gap too narrow for the jet comes after every other
const BEND_M = 10, PER_DEG = 0.15;                                                                  // room more at a corner of 180 degrees; a degree in metres

const rad = (d) => d * Math.PI / 180;
const course = (a, b) => Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI;
const bendOf = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
const onward = (p, h, m) => ({ f: p.f + m * Math.cos(rad(h)), r: p.r + m * Math.sin(rad(h)) });

/** Metres free round a point: to the nearest aircraft or the edge, `most` at most. */
const freeAt = ({ plan, others }, p, most) => (G.isOnDeck(plan, p) ? others.reduce((least, o) => (Math.abs(o.f - p.f) < 11 + least && Math.abs(o.r - p.r) < 11 + least ? Math.min(least, fromOutline(o, p)) : least), Math.min(most, G.toEdge(plan.hull, p), G.toEdge(plan.island, p))) : -1);

function* linesOf(q) {
  const { from, to, type, others } = q, half = TYPES[type].halfWidthM + SPARE_M, known = new Map(), open = [];
  const atEnds = [from, to].map(e => ({ e, room: Math.min(half, freeAt(q, e, half)) - 0.1 })), needAt = (p) => atEnds.reduce((m, { e, room }) => (G.gap(p, e) < AT_END_M ? Math.min(m, room + (half - room) * G.gap(p, e) / AT_END_M) : m), half); // as much room as it has where it stands, more and more away from there
  const blockerAt = (p) => { const need = needAt(p); return others.find(o => Math.abs(o.f - p.f) < 11 + half && Math.abs(o.r - p.r) < 11 + half && fromOutline(o, p) < need) ?? (freeAt({ ...q, others: [] }, p, half) < need ? 'EDGE' : null); };
  function hitOn(a, b) { // the first thing on a piece, the middle of where it is
    const key = `${a.f.toFixed(1)},${a.r.toFixed(1)},${b.f.toFixed(1)},${b.r.toFixed(1)}`; if (known.has(key)) return known.get(key);
    const n = Math.ceil(G.gap(a, b) / LOOK_M), on = []; let who = null;
    for (let i = 1; i < n; i += 1) { const p = { f: a.f + (b.f - a.f) * i / n, r: a.r + (b.r - a.r) * i / n }; if ([a, b].some(c => c.isTight && G.gap(c, p) < AT_END_M)) continue; const o = blockerAt(p); if (who && o !== who) break; if (o) { who = o; on.push(p); } }
    const hit = who && on[on.length >> 1]; known.set(key, hit); return hit;
  }
  function beside(p, a, b, side) { // moved out to one side: the first place with the room its corner needs, else where most of it is
    const h = course(a, b) + 90 * side; let best = null;
    for (let m = LOOK_M; m <= OUT_M; m += LOOK_M) {
      const x = onward(p, h, m), need = half + BEND_M * Math.sin(rad(Math.abs(bendOf(course(a, x), course(x, b)))) / 2), has = freeAt(q, x, need); if (has < 0) { if (best && !best.isTight) break; continue; } // through whoever stands there, to the other side
      if (has < needAt(x) && best && !best.isTight) break; // behind the next one
      if (!best || has / need > best.share) best = { ...x, share: has / need, isTight: has < needAt(x) }; if (has >= need) break;
    }
    return best;
  }
  const costOf = (row) => {
    let m = 0, turning = 0; for (let i = 1; i < row.length; i += 1) { m += G.gap(row[i - 1], row[i]) + (row[i].isTight ? TIGHT_M : 0); if (i > 1) turning += Math.abs(bendOf(course(row[i - 2], row[i - 1]), course(row[i - 1], row[i]))); }
    const ends = [[from.h, course(row[0], row[1])], [to.h, course(row.at(-2), row.at(-1))]].map(([h, c]) => Math.min(Math.abs(bendOf(h, c)), Math.abs(bendOf(h + 180, c)))); // the nose or the tail ahead
    return m + (turning + ends[0] + ends[1]) * PER_DEG;
  };
  open.push({ row: [from, to], cost: costOf([from, to]) }); let last = null, given = 0;
  for (let n = 0; n < MOST && open.length; n += 1) {
    let k = 0; for (let i = 1; i < open.length; i += 1) if (open[i].cost < open[k].cost) k = i;
    const [{ row, cost }] = open.splice(k, 1); last = { row, cost };
    let i = 1, hit = null; while (i < row.length && !(hit = hitOn(row[i - 1], row[i]))) i += 1;
    if (!hit) { given += 1; yield { row: row.map(({ f, r }) => ({ f, r })), cost, isTight: row.some(p => p.isTight) }; continue; }
    if (row.length > CORNERS + 1) continue;
    for (const side of [1, -1]) { const x = beside(hit, row[i - 1], row[i], side); if (x && row.every(c => G.gap(c, x) > APART_M)) { const next = [...row.slice(0, i), x, ...row.slice(i)]; open.push({ row: next, cost: costOf(next) }); } }
  }
  if (!given && last) yield { row: last.row.map(({ f, r }) => ({ f, r })), cost: last.cost, isTight: true }; // the best there is
}

module.exports = { linesOf, freeAt, course, bendOf, onward };
