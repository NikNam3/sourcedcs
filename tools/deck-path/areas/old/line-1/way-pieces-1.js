'use strict';

// From the line to the way, piece by piece, with as few searches as can be (the line: way-line.js; the searches: way-bend.js). Pure.
//   byPieces(q, tools)   { legs, line, notes } as byLine
// Straight on the line. At a bend an arc on its inside; where that has no room the corner goes farther out; where that has none either a search, only there (`along`).
// Its own corner lies straight ahead of or behind its place, so out of it and into the other no search is needed either. One that comes out ahead and goes in back turns round once, in one search at an end.

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { linesOf, sceneOf, course, bendOf, onward } = require('./way-line.js');
const { byLine, follow, along, pointsOf, joined, priceOf } = require('./way-bend.js');

const INSIDE_M = Object.freeze([25, 18, 13, 9, 7]), OUTSIDE_M = Object.freeze([13, 9, 7]), FARTHER_M = 12, ARC_M = 1.5, SMALL_DEG = 2, SPARE_M = 0.5, LINES = 3; // turns tried inside, and at a corner moved out; moved out at most; a place every so often; no bend
const rad = (d) => d * Math.PI / 180;

/** How far before and behind a corner a turn begins. */
const cutOf = (deg, radius) => radius * Math.tan(rad(deg) / 2);
function arcAt(c, a, b, radius) {
  const by = bendOf(a, b), s = Math.sign(by) || 1, o = onward(onward(c, a, -cutOf(Math.abs(by), radius)), a + 90 * s, radius), n = Math.max(2, Math.ceil(radius * rad(Math.abs(by)) / ARC_M));
  return Array.from({ length: n + 1 }, (_, i) => ({ ...onward(o, a + by * i / n - 90 * s, radius), h: a + by * i / n }));
}

/** The line with its corners as far out as the turn there needs: { row, moved }. */
function widened(q, t, { row, stubs }) {
  const wide = TYPES[q.type].halfWidthM, scene = sceneOf(q, wide + SPARE_M), out = row.slice(), last = out.length - 1; let moved = 0;
  const isTurn = (x, c, y, radii) => {
    const a = course(x, c), b = course(c, y), deg = Math.abs(bendOf(a, b)); if (deg < SMALL_DEG) return true;
    return radii.some((radius) => { const cut = cutOf(deg, radius); if (cut > G.gap(x, c) || cut > G.gap(c, y)) return false; const arc = arcAt(c, a, b, radius); return [0, 180].some(k => { const l = arc.map(p => ({ ...p, h: p.h + k })); return l.every(t.isRoom) && t.isClear([l]); }); });
  };
  for (let i = 1; i < last; i += 1) {
    const x = out[i - 1], c = out[i], y = out[i + 1]; if (isTurn(x, c, y, INSIDE_M)) continue;
    const isOut = i === 1 && stubs[0], isIn = i === last - 1 && stubs[1], a = course(x, c), by = bendOf(a, course(c, y)), away = isOut ? a : isIn ? course(y, c) : a + by / 2 - 90 * (Math.sign(by) || 1);
    for (let m = 1; m <= FARTHER_M; m += 1) {
      const z = onward(c, away, m), isStraight = (isOut ? scene.isOutOf(q.from, z, wide) : scene.isFree(x, z)) && (isIn ? scene.isOutOf(q.to, z, wide) : scene.isFree(z, y)); if (!isStraight) continue;
      if (isTurn(x, z, y, OUTSIDE_M)) { out[i] = z; moved += 1; break; }
    }
  }
  return { row: out, moved };
}

function byPieces(q, t) {
  const notes = { moved: 0, searched: 0, turned: 0, lines: 0, isWhole: false, why: '', fails: {} }; let best = null, shown = null;
  for (const line of linesOf(q)) {
    if (notes.lines >= LINES || best) break; notes.lines += 1; shown ??= line;
    const { row, moved } = widened(q, t, line), pts = pointsOf(row), long = pts.at(-1).m, back = pts.map(p => ({ ...p, h: p.h + 180, m: long - p.m })).reverse(); notes.moved += moved;
    const wayAt = (e, h) => (Math.abs(bendOf(e.h, h)) < 90 ? 1 : -1), endOf = (x) => ({ ...x, gear: -x.way, m: long - x.m });
    // on the line where it stands, or on to it by one curve; a search only where neither is
    const startsBy = (o) => Object.values(follow(t, pts, q.from, 0, long, { what: 'start', ...o })), endsBy = (o) => Object.values(follow(t, back, q.to, 0, long, { isBackward: true, what: 'goal', ...o })).map(endOf);
    let starts = line.stubs[0] ? [{ legs: [], place: q.from, m: 0, way: wayAt(q.from, pts[0].h), cost: 0 }] : startsBy({ looks: 1 }), ends = line.stubs[1] ? [{ legs: [], place: q.to, m: long, gear: wayAt(q.to, pts.at(-1).h), cost: 0 }] : endsBy({ looks: 1 });
    if (!starts.length) starts = startsBy(); if (!ends.length) ends = endsBy();
    const seen = new Set();
    const go = (as, bs) => as.flatMap(s => bs.map(e => ({ s, e, cost: s.cost + e.cost }))).filter(({ s, e }) => s.way === e.gear && s.m <= e.m + 0.1).sort((x, y) => x.cost - y.cost).some(({ s, e }) => {
      const key = `${s.way} ${s.m.toFixed(1)} ${e.m.toFixed(1)}`; if (seen.has(key)) return false; seen.add(key);
      const mid = along(t, pts, row, s, e, s.way, notes); if (mid) { const legs = joined([...s.legs, ...mid, ...e.legs]); best = { legs, line: { ...line, row }, cost: priceOf(legs) }; } return !!mid;
    });
    if (go(starts, ends)) break;
    // turned round once, at the one end or the other
    for (const s of starts) if (!best) { notes.turned += 1; go([s], endsBy({ want: -s.way, what: 'goalTurn' })); }
    for (const e of ends) if (!best) { notes.turned += 1; go(startsBy({ want: e.gear, what: 'startTurn' }), [e]); }
  }
  if (best) return { legs: best.legs, line: best.line, notes };
  const whole = byLine(q, t); return { ...whole, notes: { ...whole.notes, ...notes, isWhole: true } }; // as it was before
}

module.exports = { byPieces, widened };
