'use strict';

// From the line to the way (the line: way-line.js). Pure.
//   byLine(q, tools)   { legs, line, notes } or null; tools: { isRoom, isClear, curvesTo, placesOf, near }; `near(from, to)` a search between two places close together, legs or null
// Each corner is rounded with one arc, the widest that fits. A corner that touches something is moved a few metres, the others stay; where that does not do, or it is very sharp, there is a search from before it to behind it, no farther.
// Where it has to turn round (pulled before, pushed after, or the other way about) is chosen first: where there is room enough for that near the line, and of those where it costs least: a short push, or a sharp corner that is less sharp so.

const G = require('./geometry.js');
const { linesOf, freeAt, course, bendOf, onward } = require('./way-line.js');

const RADII_M = Object.freeze([25, 18, 13, 9, 7]), ARC_M = 1.5, SHARP_DEG = 125;                     // widest first; a place every so often; sharper is searched at once
const NUDGES_M = Object.freeze([2, 3.5, 5]), NEAR_M = 18;                                            // a corner is moved so far at most; a search goes so far to each side of it
const TURN_ROOM_M = Number(process.env.TR ?? 9), CORNER_ROOM_M = Number(process.env.CR ?? 3), SPOT_M = 8, SPOTS = Number(process.env.SP ?? 12), TURN_WALKS = 40, LINES = Number(process.env.LN ?? 40), LINES_SEARCHED = 3;        // free round it to turn on the straight, at the sharpest corner; places on the line looked at; tried; curves of each; lines tried
const PUSHED = 1.6, PER_DEG = 0.15, STOP_M = 8;

const rad = (d) => d * Math.PI / 180;
const headed = (p, h, gear) => ({ f: p.f, r: p.r, h: gear > 0 ? h : h + 180 });
const mixed = (a, b, k) => ({ f: a.f + (b.f - a.f) * k, r: a.r + (b.r - a.r) * k });

/** A corner's arc, driven in one gear: { before, after, places } or null when a piece is too short for it. */
function arcAt(a, c, b, radius, gear, share) {
  const h = course(a, c), by = bendOf(h, course(c, b)), t = radius * Math.tan(rad(Math.abs(by)) / 2);
  if (t > G.gap(a, c) * share[0] || t > G.gap(c, b) * share[1]) return null;
  const s = Math.sign(by) || 1, at = onward(c, h, -t), o = onward(at, h + 90 * s, radius), n = Math.max(1, Math.ceil(radius * rad(Math.abs(by)) / ARC_M));
  const places = Array.from({ length: n + 1 }, (_, i) => { const g = h + by * i / n; return headed(onward(o, g - 90 * s, radius), g, gear); });
  return { places, before: places[0], after: places.at(-1), ok: true };
}

/** All corners of one gear: the legs' places in one row, or null with `why`. */
function rounded(row, first, last, gear, t, notes) {
  const { isRoom, isClear, near } = t, isOk = (places) => places.every(isRoom) && isClear([places]);
  const pts = row.slice(), n = pts.length, share = (i) => [i === 1 ? 1 : 0.5, i === n - 2 ? 1 : 0.5];
  const fit = (i, list = pts) => { for (const radius of RADII_M) { const x = arcAt(list[i - 1], list[i], list[i + 1], radius, gear, share(i)); if (x && isOk(x.places)) return x; } return null; };
  const parts = [];
  for (let i = 1; i < n - 1; i += 1) {
    const by = Math.abs(bendOf(course(pts[i - 1], pts[i]), course(pts[i], pts[i + 1])));
    if (by < 1) { const p = headed(pts[i], course(pts[i - 1], pts[i]), gear); parts.push({ places: [p], before: p, after: p }); continue; }
    let x = by > SHARP_DEG ? null : fit(i);
    if (!x && i > 1 && i < n - 2) { // moved a little; the corner before it has to fit still
      moves: for (const m of NUDGES_M) for (let k = 0; k < 8; k += 1) { const list = pts.slice(); list[i] = onward(pts[i], k * 45, m); const y = fit(i, list), z = y && (i === 1 ? true : fit(i - 1, list)); if (z) { pts[i] = list[i]; if (i > 1) parts[i - 2] = z; x = y; notes.moved += 1; break moves; } }
    }
    parts.push(x ?? { bad: true, i });
  }
  // joined: straight between the arcs; a search where an arc or a straight piece does not fit
  const legs = [], add = (more) => { for (const l of more) if (l.length > 1) legs.push(l); };
  let at = first, k = 0; 
  while (k <= parts.length) {
    const x = parts[k], goal = k === parts.length ? last : x.bad ? null : x.before;
    if (goal) { const straight = [at, ...Array.from({ length: Math.max(0, Math.ceil(G.gap(at, goal) / ARC_M) - 1) }, (_, i, m = Math.ceil(G.gap(at, goal) / ARC_M)) => ({ ...mixed(at, goal, (i + 1) / m), h: at.h })), goal]; if (G.gap(at, goal) < 0.05 || isOk(straight)) { if (G.gap(at, goal) >= 0.05) add([straight]); if (k < parts.length) { add([x.places]); at = x.after; } k += 1; continue; } }
    // from where it is, or nearer to the bad place, to a place on the piece behind it
    const i = Math.min(k + 1, n - 1), c = pts[Math.min(i, n - 1)], prev = pts[i - 1], next = pts[Math.min(i + 1, n - 1)];
    const inM = Math.max(0, G.gap(at, c) - NEAR_M), h1 = course(prev, c), a = inM > 1 && at !== first ? headed(onward(at, h1, inM), h1, gear) : at;
    const tail = i >= n - 2 ? last : headed(onward(c, course(c, next), Math.min(NEAR_M, G.gap(c, next) * 0.5)), course(c, next), gear);
    const run = a === at ? [at] : [at, ...Array.from({ length: Math.ceil(inM / ARC_M) }, (_, j) => headed(onward(at, h1, inM * (j + 1) / Math.ceil(inM / ARC_M)), h1, gear))];
    if (run.length > 1 && !isOk(run)) { notes.why = `straight ${i}`; return null; }
    const found = isRoom(tail) ? near(a, tail) : null; notes.searched += 1;
    if (!found) { notes.why = `search at corner ${i} of ${n - 2}`; return null; }
    add([run]); add(found); at = tail; k = tail === last ? parts.length + 1 : k + 1;
  }
  return legs;
}

/** Where to turn round, the cheapest first: { i, p, by } on the piece i, or at the corner i. */
function spotsOf(q, row, out) {
  const all = [], long = []; let m = 0; for (let i = 0; i < row.length; i += 1) { if (i) m += G.gap(row[i - 1], row[i]); long.push(m); }
  const add = (i, p, at, by, isCorner) => { const need = CORNER_ROOM_M + (TURN_ROOM_M - CORNER_ROOM_M) * (180 - by) / 180, has = freeAt(q, p, need), pushed = out > 0 ? m - at : at; if (has >= need) all.push({ i, p, by, isCorner, cost: pushed * (PUSHED - 1) + (180 - 2 * by) * PER_DEG }); };
  for (let i = 1; i < row.length - 1; i += 1) add(i, row[i], long[i], Math.abs(bendOf(course(row[i - 1], row[i]), course(row[i], row[i + 1]))), true);
  for (let i = 1; i < row.length; i += 1) { const l = G.gap(row[i - 1], row[i]); for (let x = SPOT_M; x < l - SPOT_M / 2; x += SPOT_M) add(i, mixed(row[i - 1], row[i], x / l), long[i - 1] + x, 0, false); }
  return all.sort((a, b) => a.cost - b.cost).slice(0, SPOTS);
}

/** Turned round at a spot: curves into a place beside the line and out of it again in the other gear; { before, legs, after, head, tail } with the rest of the line on both sides. */
function turnedAt(row, spot, gear, t, ends) {
  const head = row.slice(0, spot.i), tail = row.slice(spot.isCorner ? spot.i + 1 : spot.i), a = head.at(-1), b = tail[0], c = spot.p, h1 = course(a, c), h2 = course(c, b), tries = [];
  const la = head.length === 1 ? G.gap(a, c) : G.gap(a, c) / 2, lb = tail.length === 1 ? G.gap(c, b) : G.gap(c, b) / 2;
  const befores = [6, 14, 24].filter(m => m < la).map(m => headed(onward(c, h1, -m), h1, gear)), afters = [6, 14, 24].filter(m => m < lb).map(m => headed(onward(c, h2, m), h2, -gear));
  if (head.length === 1) befores.push(ends.first); if (tail.length === 1) afters.push(ends.last);
  const g1 = gear > 0 ? h1 : h1 + 180, g2 = gear > 0 ? h2 + 180 : h2, by = bendOf(g1, g2), curve = (x, y, g) => [7, 11].flatMap(radius => (g > 0 ? t.curvesTo(x, y, radius) : t.curvesTo(y, x, radius)).map(k => ({ x, y, g, k, m: k.straight + rad(Math.abs(k.first) + Math.abs(k.last)) * radius, deg: Math.abs(k.first) + Math.abs(k.last) })));
  const price = (k) => k.m * (k.g > 0 ? 1 : PUSHED) + k.deg * PER_DEG, walk = (k) => { if (k.leg !== undefined) return k.leg; const all = t.placesOf(k.g > 0 ? k.x : k.y, k.k, ARC_M, t.isRoom), leg = all && (k.g > 0 ? [k.x, ...all.slice(0, -1), k.y] : [k.x, ...all.slice(0, -1).reverse(), k.y]); k.leg = leg && t.isClear([leg]) ? leg : null; return k.leg; };
  for (const turnBy of Math.abs(by) > 150 ? [by, by - Math.sign(by || 1) * 360] : [by]) for (const share of [0.5, 0.25, 0.75]) for (const x of [0, 8, -8, 16]) for (const side of [0, 7, -7, 14, -14]) {
    const p = { ...onward(onward(c, h1, x), h1 + 90, side), h: g1 + turnBy * share }; if (!t.isRoom(p)) continue;
    const best = (list) => list.sort((k, l) => price(k) + k.off - price(l) - l.off).slice(0, 2), ins = best(befores.flatMap(o => curve(o, p, gear).map(k => ({ ...k, off: -G.gap(o, c) * (gear > 0 ? 1 : PUSHED) })))), outs = best(afters.flatMap(o => curve(p, o, -gear).map(k => ({ ...k, off: -G.gap(o, c) * (gear < 0 ? 1 : PUSHED) }))));
    for (const i of ins) for (const o of outs) tries.push({ i, o, cost: price(i) + i.off + price(o) + o.off });
  }
  for (const { i, o } of tries.sort((x, y) => x.cost - y.cost).slice(0, TURN_WALKS)) if (walk(i) && walk(o)) return { before: i.x, after: o.y, legs: [i.leg, o.leg], head: [...head, i.x], tail: [o.y, ...tail] };
  return null;
}

const isPushed = ([a, b]) => (b.f - a.f) * Math.cos(rad(a.h)) + (b.r - a.r) * Math.sin(rad(a.h)) < 0;
const joined = (parts) => parts.reduce((out, leg) => { if (out.length && isPushed(out.at(-1)) === isPushed(leg)) out[out.length - 1] = [...out.at(-1), ...leg.slice(1)]; else out.push(leg); return out; }, []);

const turnedBy = (legs) => legs.reduce((sum, leg) => sum + leg.slice(1).reduce((d, p, i) => d + Math.abs(bendOf(leg[i].h, p.h)), 0), 0);
const priceOf = (legs) => legs.reduce((sum, leg) => sum + G.lengthOf(leg) * (isPushed(leg) ? PUSHED : 1) + STOP_M, -STOP_M) + turnedBy(legs) * PER_DEG;

function byLine(q, t0) {
  const notes = { moved: 0, searched: 0, lines: 0, why: 'no line', fails: {} }, ends = { first: q.from, last: q.to }, lines = [];
  const fail = (why) => { notes.why = why; notes.fails[why] = (notes.fails[why] ?? 0) + 1; }, all = linesOf(q, t0.isRoom);
  let best = null;
  const take = (legs, line, spot) => { const way = joined(legs), cost = priceOf(way); if (!best || cost < best.cost) best = { legs: way, line, spot, cost }; };
  const lineAt = (n) => { while (lines.length <= n) { const l = all.next(); if (l.done) return null; lines.push(l.value); } return lines[n]; };
  // the cheapest first, until none of those left can be cheaper; with arcs and curves only, and if none does, with a search where they do not fit
  for (const isSearched of [false, true]) {
    const t = isSearched ? t0 : { ...t0, near: () => null };
    for (let n = 0; n < (isSearched ? LINES_SEARCHED : LINES); n += 1) {
      const line = lineAt(n); if (!line || (best && line.cost >= best.cost)) break;
      notes.lines = Math.max(notes.lines, n + 1);
      if (line.out === line.into) { const legs = rounded(line.row, q.from, q.to, line.out, t, notes); if (legs) take(legs, line); else fail(notes.why); continue; }
      const spots = spotsOf(q, line.row, line.out); if (!spots.length) fail('nowhere to turn round');
      for (const spot of spots) {
        const turning = turnedAt(line.row, spot, line.out, t, ends); if (!turning) { fail(spot.isCorner ? 'turning at a corner' : 'turning on a straight'); continue; }
        const { before, after, legs, head, tail } = turning, a = before === q.from ? [] : rounded(head, q.from, before, line.out, t, notes), b = a && (after === q.to ? [] : rounded(tail, after, q.to, line.into, t, notes));
        if (b) { take([...a, ...legs, ...b], line, spot); break; }
        fail(a ? 'after the turn' : 'before the turn');
      }
    }
    if (best) { notes.isSearched = isSearched; break; }
  }
  return best ? { ...best, notes } : { legs: null, line: lines[0] ?? null, notes };
}

module.exports = { byLine };
