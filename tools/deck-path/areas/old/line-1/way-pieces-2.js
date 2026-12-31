'use strict';

// From the line to the way, piece by piece, with as few searches as can be (the line: way-line.js; the searches: way-bend.js). Pure.
//   byPieces(q, tools)   { legs, line, notes } as byLine
// Straight on the line. At a bend an arc on its inside; where that has no room the corner goes farther out; where that has none either a search, only there (`along`).
// Its own corner lies straight ahead of or behind its place, so out of it and into the other no search is needed either. One that comes out ahead and goes in back turns round once, in one search at an end.

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { linesOf, sceneOf, course, bendOf, onward } = require('./way-line.js');
const { byLine, follow, along, pointsOf, joined } = require('./way-bend.js');

const INSIDE_M = Object.freeze([25, 18, 13, 9, 7]), OUTSIDE_M = Object.freeze([13, 9, 7]), FARTHER_M = 12, ARC_M = 1.5, SMALL_DEG = 2, SPARE_M = 0.5, LINES = 3, SHARE = 0.6, LOOKS = 300; // turns tried inside, and at a corner moved out; moved out at most; a place every so often; no bend
const rad = (d) => d * Math.PI / 180;

/** How far before and behind a corner a turn begins. */
const cutOf = (deg, radius) => radius * Math.tan(rad(deg) / 2);
function arcAt(c, a, b, radius) {
  const by = bendOf(a, b), s = Math.sign(by) || 1, o = onward(onward(c, a, -cutOf(Math.abs(by), radius)), a + 90 * s, radius), n = Math.max(2, Math.ceil(radius * rad(Math.abs(by)) / ARC_M));
  return Array.from({ length: n + 1 }, (_, i) => ({ ...onward(o, a + by * i / n - 90 * s, radius), h: a + by * i / n }));
}

/** The line for a jet that goes along it one way about (`gear` 1 pulled, -1 pushed): each corner where a turn fits { f, r, radius }, moved out where it must; one without a radius has no room for any. */
function planned(q, t, { row, stubs }, gear, notes) {
  const wide = TYPES[q.type].halfWidthM, scene = sceneOf(q, wide + SPARE_M), out = row.map(({ f, r }) => ({ f, r, radius: 0, cut: 0 })), last = out.length - 1; out[0].isPlanned = true;
  const turnAt = (x, c, y, radii, before, after) => {
    const a = course(x, c), b = course(c, y), deg = Math.abs(bendOf(a, b)); if (deg < SMALL_DEG) return { radius: radii[0], cut: 0 };
    for (const radius of radii) { const cut = cutOf(deg, radius); if (cut > before || cut > after) continue; const l = arcAt(c, a, b, radius).map(p => ({ ...p, h: gear > 0 ? p.h : p.h + 180 })); if (l.every(t.isNearRoom) && t.isClear([l])) return { radius, cut }; }
    return null;
  };
  for (let i = 1; i < last; i += 1) {
    const x = out[i - 1], c = out[i], y = out[i + 1], left = (p) => G.gap(x, p) - x.cut, next = (p) => G.gap(p, y) * (i + 1 < last ? SHARE : 1);
    const at = turnAt(x, c, y, INSIDE_M, left(c), next(c)) ?? turnAt(x, c, y, OUTSIDE_M, left(c), G.gap(c, y)); if (at) { Object.assign(c, at); continue; }
    const isOut = i === 1 && stubs[0], isIn = i === last - 1 && stubs[1], a = course(x, c), by = bendOf(a, course(c, y)), away = isOut ? a : isIn ? course(y, c) : a + by / 2 - 90 * (Math.sign(by) || 1);
    for (let m = 1; m <= FARTHER_M; m += 1) {
      const z = onward(c, away, m), isStraight = (isOut ? scene.isOutOf(q.from, z, wide) : scene.isFree(x, z)) && (isIn ? scene.isOutOf(q.to, z, wide) : scene.isFree(z, y)); if (!isStraight) continue;
      // the corner before it turns a little otherwise now
      const w = out[i - 2], again = w && x.radius ? turnAt(w, x, z, INSIDE_M.filter(r => r <= x.radius), G.gap(w, x) - w.cut, G.gap(x, z)) : x; if (!again) continue;
      const here = turnAt(x, z, y, OUTSIDE_M, G.gap(x, z) - again.cut, G.gap(z, y)); if (!here) continue;
      if (again !== x) Object.assign(x, again); out[i] = { ...z, ...here }; notes.moved += 1; break;
    }
  }
  return out;
}

/** One line, one way about on it: { legs, row } or null. What does not go out of its place or into the other that way turns round there. */
function oneWay(q, t, line, gear, notes) {
  const row = planned(q, t, line, gear, notes), pts = pointsOf(row), long = pts.at(-1).m, back = pts.map(p => ({ ...p, h: p.h + 180, m: long - p.m })).reverse(), wayAt = (e, h) => (Math.abs(bendOf(e.h, h)) < 90 ? 1 : -1);
  // where it stands on the line; else one curve on to it; a search only where neither goes
  const isStraight = [line.stubs[0] && wayAt(q.from, pts[0].h) === gear, line.stubs[1] && wayAt(q.to, pts.at(-1).h) === gear];
  const reach = (list, e, way, o) => [1, LOOKS].reduce((x, looks) => x ?? follow(t, list, e, 0, long, { want: way, looks, ...o })[way], undefined);
  const s = isStraight[0] ? { legs: [], place: q.from, m: 0 } : reach(pts, q.from, gear, { what: line.stubs[0] ? 'startTurn' : 'start' }); if (!s) return null;
  const x = isStraight[1] ? null : reach(back, q.to, -gear, { isBackward: true, what: line.stubs[1] ? 'goalTurn' : 'goal' }), e = isStraight[1] ? { legs: [], place: q.to, m: long } : x && { ...x, m: long - x.m }; if (!e || s.m > e.m + 0.1) return null;
  const mid = along(t, pts, row, s, e, gear, notes); return mid && { legs: joined([...s.legs, ...mid, ...e.legs]), row };
}

function byPieces(q, t) {
  const notes = { moved: 0, searched: 0, turned: 0, lines: 0, isWhole: false, why: '', fails: {} }; let shown = null;
  for (const line of linesOf(q)) {
    if (notes.lines >= LINES) break; notes.lines += 1; shown ??= line;
    const turns = (gear) => [[0, q.from, line.row[0], line.row[1]], [1, q.to, line.row.at(-2), line.row.at(-1)]].reduce((sum, [i, e, a, b]) => sum + ((Math.abs(bendOf(e.h, course(a, b))) < 90 ? 1 : -1) === gear ? 0 : line.stubs[i] ? 1 : 0.9), 0);
    for (const gear of [1, -1].sort((a, b) => turns(a) - turns(b))) { const found = oneWay(q, t, line, gear, notes); if (found) { notes.turned = Math.round(turns(gear)); return { legs: found.legs, line: { ...line, row: found.row }, notes }; } }
  }
  const whole = byLine(q, t); return { ...whole, notes: { ...whole.notes, ...notes, isWhole: true } }; // as it was before
}

module.exports = { byPieces, planned };
