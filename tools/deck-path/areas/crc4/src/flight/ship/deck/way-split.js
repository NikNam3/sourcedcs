'use strict';

// A way where no plain curve goes all the way: in pieces, each a plain curve, split only where one does not fit; searched only in the corners at its two ends. Pure.
//   splitWay(q, tools)   legs as way.js has them, or null; `tools` its curves: { curvesTo, placesOf, endsAt, turnOf, RADII_M, STEP_M, PUSHED, PER_DEG, LEG_M }
// The way begins at one of the START's places, ends at one of the GOAL's, and goes by one place of each layer between. A layer is put in at a bend of the shortest way by the rough map, near where
// the curves got stuck; if that does not do, beside the one that stands there, to its left and right. Always the cheapest row of curves is looked at next, and only its curves are walked along.

const G = require('./geometry.js');
const C = require('./cells.js');
const { roomFor, clearBetween, isPointFree } = require('./way-room.js');
const { farFrom, moved, ARCS, TURN_M, TURN_DEG } = require('./way-search.js');

const STEP = TURN_M * TURN_DEG * Math.PI / 180;
const CORNER = Object.freeze({ looks: 50, outM: [25, 25, 45, 45] }), ON = Object.freeze({ looks: 60, outM: [45, 45, 60, 60] }); // a corner is searched in rounds of so many places, so far out of it
const DOORS = 14, BANDS_M = Object.freeze([6, 12, 18, 25, 35]);      // so many places of a corner a curve may begin at, near and far ones
const SIDES_M = Object.freeze([0, 5, -5, 10, -10]), TILTS = Object.freeze([0, 15, -15, 30, -30]), PAST_M = Object.freeze([10, 13, 17]);
const LAYERS = 5, WALKS = 350, SPLIT_M = 14, CORNER_M = 30, PER_PAIR = 3;           // layers between the ends; curves walked along for one row of layers; not nearer to another layer, nor to an end: that is its corner, and searched; curves of a pair of places
const NEAREST = 40, BETTER = 500, FIRST_WALKS = 40; // pairs of ends tried first; cheaper curves looked at once one fits; curves walked along before it is split again
const SPLITS = 3; // splits tried for a better one than a dear curve
const DEAR = 1.2; // so many times what the cheapest row would cost if nobody stood there
const RUN = 8, NEARER = 0.7, EXITS = 20, APART_M = 3; // `isByRun`: out of the corner is where it can go straight on for so many steps and comes nearer by that share of it; so many such places, so far apart
const FINE = 40, FINE_M = 2, FINE_DEG = 15, FINE_WALKS = 1500; // the last try: so many places of a corner, one per so many metres and degrees; curves walked along
const CHANGE = 9, STEER = 0.4, CURVE = 0.12, HASTE = 1.2, BIN_M = 5, BIN_DEG = 45, LINE_M = 3;

const rad = (deg) => deg * Math.PI / 180;
const isPushed = ([a, b]) => (b.f - a.f) * Math.cos(rad(a.h)) + (b.r - a.r) * Math.sin(rad(a.h)) < 0;
const back = (legs) => legs.map(leg => leg.slice().reverse()).reverse();
function joined(parts) {
  const out = [];
  for (const leg of parts) { if (leg.length < 2) continue; if (out.length && isPushed(out.at(-1)) === isPushed(leg)) out[out.length - 1] = [...out.at(-1), ...leg.slice(1)]; else out.push(leg); }
  return out;
}

/** One corner, searched from its end outwards. For the goal's (`isBackward`) a move ahead is one that is pushed when it is driven. */
function cornerOf(q, isBackward, tools, isRoom, isClear) {
  const { looks, outM: outs } = tools.isByRun ? ON : CORNER;
  const [root, other] = isBackward ? [q.to, q.from] : [q.from, q.to], open = C.createHeap(), done = new Set(), best = new Map(), seen = [], far = farFrom({ ...q, from: root, to: other });
  const keyOf = (p, way) => (((Math.round(p.f) + 500) * 1000 + Math.round(p.r) + 500) * 24 + ((Math.round(p.h / TURN_DEG) % 24) + 24) % 24) * 3 + way + 1, left = (p) => { const m = far(p); return m === Infinity ? G.gap(p, other) * 1.5 : m; };
  let later = [], rounds = 0;
  const exits = [];
  /** The human's: a place it can go straight on from for so many steps is out of the corner; a curve may begin there. */
  const isExit = (n) => { if (!tools.isByRun || !n.way) return false; let p = n.p; for (let i = 0; i < RUN; i += 1) { p = moved(p, { way: n.way, steer: 0 }, STEP); if (!isRoom(p)) return false; } return left(n.p) - left(p) >= NEARER * RUN * STEP; };
  open.push(0, { p: root, way: 0, steer: 0, cost: 0, before: null, isSure: true });
  function look() {
    if (rounds >= outs.length) return false;
    const outM = outs[rounds]; rounds += 1;
    later = later.filter((x) => { if (G.gap(x.n.p, root) > outM) return true; open.push(x.rank, x.n); return false; });
    for (let n = 0; n < looks && open.size;) {
      const at = open.pop(), key = keyOf(at.p, at.way);
      if (done.has(key)) continue;
      done.add(key); seen.push(at); n += 1;
      if (globalThis.TR) globalThis.TR.visited.push({ f: at.p.f, r: at.p.r, h: at.p.h, isBackward, before: at.before && { f: at.before.p.f, r: at.before.p.r } });
      if (isExit(at)) { exits.push(at); continue; }
      for (const arc of ARCS) {
        const p = moved(at.p, arc, STEP), next = keyOf(p, arc.way);
        if (done.has(next) || !isRoom(p)) continue;
        const cost = at.cost + STEP * ((arc.way < 0) !== isBackward ? tools.PUSHED : 1) * (1 + CURVE * Math.abs(arc.steer)) + (at.way !== 0 && at.way !== arc.way ? CHANGE : 0) + STEER * Math.abs(arc.steer - at.steer), rank = cost + HASTE * left(p);
        if ((best.get(next) ?? Infinity) <= cost) continue;
        best.set(next, cost);
        const node = { p, way: arc.way, steer: arc.steer, cost, before: at };
        if (G.gap(p, root) > outM) later.push({ rank, n: node }); else open.push(rank, node);
      }
    }
    return true;
  }
  /** Whether it gets there between the steps too: asked only of those a curve is to begin at. */
  const isSure = (n) => { if (n.isSure === undefined) n.isSure = isSure(n.before) && isClear([[n.before.p, n.p]]); return n.isSure; };
  function legsTo(n) {
    const steps = [], legs = [];
    for (let x = n; x; x = x.before) steps.unshift(x);
    steps.forEach((x, i) => { if (i === 0) return; if (i === 1 || x.way !== steps[i - 1].way) legs.push([steps[i - 1].p]); legs.at(-1).push(x.p); });
    return isBackward ? back(legs) : legs;
  }
  /** The likeliest places to go on from, near and far, no two of them nearly the same. */
  function doors(isFine = false) {
    const [binM, binDeg, most] = isFine ? [FINE_M, FINE_DEG, FINE] : [BIN_M, BIN_DEG, DOORS];
    const bins = new Map(), bands = [], out = [];
    for (const n of seen) { const key = `${Math.round(n.p.f / binM)}|${Math.round(n.p.r / binM)}|${Math.round((((n.p.h % 360) + 360) % 360) / binDeg) % Math.round(360 / binDeg)}`, has = bins.get(key); if (!has || n.cost < has.cost) bins.set(key, n); }
    const near = (a, b) => G.gap(a.p, b.p) < APART_M && Math.abs(((a.p.h - b.p.h) % 360 + 540) % 360 - 180) < 20;
    for (const n of exits.sort((x, y) => x.cost + left(x.p) - y.cost - left(y.p))) if (out.length < EXITS && !out.some(o => near(o, n)) && isSure(n)) out.push(n);
    const isIn = new Set(out), upTo = Math.max(most, out.length + 4);
    for (const n of [...bins.values()].sort((x, y) => x.cost + left(x.p) - y.cost - left(y.p))) { const m = G.gap(n.p, root), i = BANDS_M.findIndex(b => m < b); (bands[i < 0 ? BANDS_M.length : i] ??= []).push(n); }
    for (let i = 0; out.length < upTo && bands.some(b => b && b.length > i); i += 1) for (const b of bands) if (b?.[i] && out.length < upTo && !isIn.has(b[i]) && isSure(b[i])) out.push(b[i]);
    return out.map(n => (n.place ??= { p: n.p, cost: n.cost, legs: () => legsTo(n) }));
  }
  return { look, doors, far, exits };
}

/** The shortest way for a round jet by the rough map, pulled tight: { line: [{ f, r, m }], bends: [m] }, m metres from its beginning. */
function routeOf(q, far) {
  const isFree = isPointFree(q), raw = [{ f: q.from.f, r: q.from.r }];
  for (let n = 0; n < 250; n += 1) {
    const p = raw.at(-1), m = far(p); let best = null;
    if (m < LINE_M * 1.5) break;
    for (let a = 0; a < 360; a += 15) { const x = { f: p.f + LINE_M * Math.cos(rad(a)), r: p.r + LINE_M * Math.sin(rad(a)) }, v = far(x); if (v < (best?.v ?? m)) best = { f: x.f, r: x.r, v }; }
    if (!best) break;
    raw.push(best);
  }
  raw.push({ f: q.to.f, r: q.to.r });
  const isStraight = (a, b) => { const n = Math.ceil(G.gap(a, b) / 2); for (let i = 1; i < n; i += 1) if (!isFree({ f: a.f + (b.f - a.f) * i / n, r: a.r + (b.r - a.r) * i / n })) return false; return true; };
  const tight = [raw[0]]; for (let i = 0; i < raw.length - 1;) { let k = raw.length - 1; while (k > i + 1 && !isStraight(raw[i], raw[k])) k -= 1; tight.push(raw[k]); i = k; }
  return measured(tight);
}
/** A row of corners with a point every few metres. */
function measured(tight) {
  const line = [], bends = []; let m = 0;
  tight.forEach((p, i) => { if (i === 0) { line.push({ f: p.f, r: p.r, m }); return; } const a = tight[i - 1], long = G.gap(a, p), n = Math.max(1, Math.round(long / LINE_M)); for (let k = 1; k <= n; k += 1) line.push({ f: a.f + (p.f - a.f) * k / n, r: a.r + (p.r - a.r) * k / n, m: m + long * k / n }); m += long; if (i < tight.length - 1) bends.push(m); });
  return { line, bends, long: m };
}
function nearestOn(line, p) { let least = Infinity, m = 0; for (const x of line) { const d = (x.f - p.f) ** 2 + (x.r - p.r) ** 2; if (d < least) { least = d; m = x.m; } } return m; }
/** Where it is so far along, and which way it goes there, looked at over 15 m to each side. */
function pointOn(line, m) { const i = line.findIndex(x => x.m >= m), k = i < 0 ? line.length - 1 : i, a = line[Math.max(0, k - 5)], b = line[Math.min(line.length - 1, k + 5)]; return { ...line[k], h: Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI }; }

function splitWay(q0, tools) {
  const q = { ...q0, effort: undefined }, isRoom = roomFor(q), isClear = clearBetween(q), { curvesTo, RADII_M, PUSHED, PER_DEG, LEG_M } = tools;
  const start = cornerOf(q, false, tools, isRoom, isClear), goal = cornerOf(q, true, tools, isRoom, isClear), route = routeOf(q, start.far), known = new Map(), along = new Map();
  if (start.far(q.from) === Infinity) return null;
  const ends = tools.endsAt(q.to).filter(e => e.metres > 0 && [e.at, ...e.back].every(isRoom) && isClear([[e.at, ...e.back]])).map(e => ({ p: e.at, cost: e.metres * PUSHED, legs: () => [[e.at, ...e.back]] }));
  /** The first place of a curve where it does not fit, or null; its middle is looked at first, there it is where others stand. */
  const stuckAt = (all) => { const n = all.length; for (let step = 16; step >= 1; step /= 2) for (let i = step - 1; i < n; i += step) if ((step === 16 || (i + 1) % (step * 2) !== 0) && !isRoom(all[i])) return all[i]; return null; };
  /** The curves from one place to another, the cheapest first; each is walked along once. */
  const curvesOf = (x, y) => {
    if (!known.has(x)) known.set(x, new Map());
    const mine = known.get(x); if (mine.has(y)) return mine.get(y);
    const all = RADII_M.flatMap(radius => [false, true].flatMap(isBack => (isBack ? curvesTo(y.p, x.p, radius) : curvesTo(x.p, y.p, radius)).map((c) => { const deg = Math.abs(c.first) + Math.abs(c.last); return { c, isBack, cost: (c.straight + rad(deg) * radius + deg * PER_DEG) * (isBack ? PUSHED : 1) }; }))).sort((a, b) => a.cost - b.cost).slice(0, PER_PAIR);
    mine.set(y, all); return all;
  };
  function walk(x, y, t) {
    if (t.is !== undefined) return t.is;
    const from = t.isBack ? y.p : x.p, all = tools.placesOf(from, t.c, tools.STEP_M, () => true), stuck = stuckAt(all);
    t.leg = t.isBack ? [x.p, ...all.slice(0, -1).reverse(), y.p] : [x.p, ...all.slice(0, -1), y.p];
    t.is = !stuck && isClear([t.leg]); t.stuck = stuck ?? (t.is ? null : all[all.length >> 1]);
    return t.is;
  }
  /** The cheapest row of curves through all layers that can be driven, or null; `walks` how many may be looked at. */
  const row0 = {};
  function rowThrough(layers, most, limit = Infinity) {
    const gaps = layers.slice(1).map((l, i) => l.places.map(y => layers[i].places.map((x) => { const all = curvesOf(x, y); return { x, y, all, k: 0 }; })));
    for (let walks = 0; walks < most;) {
      let costs = layers[0].places.map(x => x.cost), lasts = costs.map(() => null); const from = [];
      for (const gap of gaps) {
        const next = [], by = [], turns = [];
        for (const pairs of gap) {
          let best = Infinity, n = -1;
          for (let i = 0; i < pairs.length; i += 1) {
            if (costs[i] === Infinity) continue;
            const w = pairs[i]; while (w.k < w.all.length && w.all[w.k].is === false) w.k += 1;
            if (w.k === w.all.length) continue;
            const t = w.all[w.k], cost = costs[i] + t.cost + (lasts[i] !== null && lasts[i] !== t.isBack ? LEG_M : 0);
            if (cost < best) { best = cost; n = i; }
          }
          next.push(n < 0 ? Infinity : best + pairs[0].y.cost); by.push(n); turns.push(n < 0 ? null : pairs[n].all[pairs[n].k].isBack);
        }
        from.push(by); costs = next; lasts = turns;
      }
      const least = Math.min(...costs); if (least >= limit) return null; row0.least ??= least;
      const row = []; for (let g = gaps.length - 1, y = costs.indexOf(least); g >= 0; g -= 1) { const w = gaps[g][y][from[g][y]]; row.unshift({ x: w.x, y: w.y, t: w.all[w.k] }); y = from[g][y]; }
      if (!row.some((n) => { if (n.t.is === undefined) walks += 1; return !walk(n.x, n.y, n.t); })) return Object.assign(row, { cost: least });
    }
    return null;
  }
  /** The gap between two layers where the most curves got stuck: { i, m: where along the route, at: those places }. */
  function worstGap(layers) {
    let worst = null;
    for (let i = 1; i < layers.length; i += 1) { const all = layers[i - 1].places.flatMap(x => layers[i].places.flatMap(y => known.get(x)?.get(y) ?? [])), bad = all.filter(t => t.is === false), share = bad.length / Math.max(1, bad.length + 20 * all.filter(t => t.is).length); if (bad.length && (!worst || share > worst.share)) worst = { i, share, at: bad.map(t => t.stuck) }; }
    if (worst) { const ms = worst.at.map(p => (along.has(p) ? along.get(p) : along.set(p, nearestOn(route.line, p)).get(p))).sort((a, b) => a - b); worst.m = ms[ms.length >> 1]; }
    return worst;
  }
  const tilts = tools.isByRun ? [...TILTS, ...TILTS.map(t => t + 180)] : TILTS; // the nose ahead, or pushed the tail ahead
  const optionsAt = (places) => places.filter(isRoom).map(p => ({ p, cost: 0, legs: () => [] }));
  const byBend = (m) => { const p = pointOn(route.line, m); return optionsAt(SIDES_M.flatMap(side => tilts.map(tilt => ({ f: p.f - side * Math.sin(rad(p.h)), r: p.r + side * Math.cos(rad(p.h)), h: p.h + tilt })))); };
  const past = (gap) => { // left and right of the one most of them got stuck at
    const count = new Map(); for (const p of gap.at) { const o = q.others.reduce((best, x) => (G.gap(x, p) < G.gap(best, p) ? x : best)); count.set(o, (count.get(o) ?? 0) + 1); }
    const o = [...count].sort((a, b) => b[1] - a[1])[0]?.[0]; if (!o) return null;
    const m = nearestOn(route.line, o), h = pointOn(route.line, m).h; return { m, places: optionsAt([1, -1].flatMap(side => PAST_M.flatMap(d => tilts.map(tilt => ({ f: o.f - side * d * Math.sin(rad(h)), r: o.r + side * d * Math.cos(rad(h)), h: h + tilt }))))) };
  };

  /** The human's: the ends nearest to each other are tried first. With one curve that fits, the cheaper ones of all pairs are looked at too, for a better one. None: where they got stuck is where to split. */
  function nearest(from, to) {
    const pairs = from.flatMap(x => to.map(y => ({ x, y, d: G.gap(x.p, y.p) }))).sort((a, b) => a.d - b.d).slice(0, NEAREST), costOf = ({ x, y, t }) => x.cost + t.cost + y.cost;
    let best = null;
    for (const { x, y } of pairs) { const t = curvesOf(x, y)[0]; if (t && walk(x, y, t)) { best = { x, y, t }; break; } }
    if (!best) return null;
    const most = costOf(best), all = from.flatMap(x => to.flatMap(y => (x.cost + y.cost + G.gap(x.p, y.p) < most ? curvesOf(x, y).map(t => ({ x, y, t })) : []))).filter(o => o.t.is !== false && costOf(o) < most).sort((a, b) => costOf(a) - costOf(b)).slice(0, BETTER);
    best = all.find(o => walk(o.x, o.y, o.t)) ?? best;
    return Object.assign([best], { cost: costOf(best) });
  }

  start.look(); goal.look();
  let isFine = false;
  const first = { m: 0, places: [] }, last = { m: route.long, places: [] }, refill = () => { first.places = start.doors(isFine); last.places = [...goal.doors(isFine), ...ends]; }; refill();
  const legsOf = (row) => row && joined([...row[0].x.legs(), ...row.map(({ t }) => t.leg), ...row.at(-1).y.legs()]);
  /** The best so far; what is dear for what it would cost if nobody stood there is not taken before a split was tried too, nor what was split early before the rows with fewer splits were looked at in full. */
  let layers = [first, last], isPastTried = false, isSplitOut = false, best = null;
  const had = [], limitOf = () => (best ? best.cost - LEG_M : Infinity), isDear = () => best.cost > row0.least * DEAR;
  const done = () => { if (globalThis.TR && best) Object.assign(globalThis.TR, { route: route.line, splits: layers.slice(1, -1).map(l => l.places.map(x => x.p)), pieces: [best[0].x.legs().flat(), ...best.map(({ t }) => t.leg), best.at(-1).y.legs().flat()], tried: [...known.values()].flatMap(m => [...m.values()].flat()).filter(t => t.is === false).map(t => t.stuck) }); return legsOf(best); };
  rowThrough(layers, 1); best = nearest(first.places, last.places);
  if (best && !isDear()) return done();
  for (let n = 0; n < 9; n += 1) {
    if (n > 0) {
      const row = rowThrough(layers, layers.length < LAYERS + 2 && !isSplitOut ? FIRST_WALKS * (layers.length - 1) : WALKS, limitOf());
      if (globalThis.DBG) console.log('   layers', layers.map(l => `${Math.round(l.m)}m:${l.places.length}`).join(' '), 'bends', route.bends.map(Math.round).join(), row ? 'THROUGH' : 'none', best ? `best ${Math.round(best.cost)}` : '', 'least', Math.round(row0.least));
      if (row) { best = row; if (isDear()) for (const l of had) best = rowThrough(l, WALKS, limitOf()) ?? best; }
      if (row || (best && n >= SPLITS)) return done();
    }
    had.push(layers);
    if (globalThis.DBG) console.log('   exits', start.exits.length, goal.exits.length);
    const gap = worstGap(layers) ?? { i: 1, m: 0, at: [] };
    const [a, b] = [layers[gap.i - 1].m, layers[gap.i].m], isIn = (m) => m > Math.max(a + SPLIT_M, CORNER_M) && m < Math.min(b - SPLIT_M, route.long - CORNER_M);
    let layer = null;
    if (layers.length < LAYERS + 2) {
      const bend = route.bends.filter(isIn).sort((x, y) => Math.abs(x - gap.m) - Math.abs(y - gap.m))[0] ?? (isIn(gap.m) && b - a > 4 * SPLIT_M ? gap.m : null);
      if (bend !== null) layer = { m: bend, places: byBend(bend) };
      if (!layer?.places.length && !isPastTried) { const p = past(gap); isPastTried = true; if (p && isIn(p.m)) layer = p; }
    }
    if (layer?.places.length) { layers = [...layers.slice(0, gap.i), layer, ...layers.slice(gap.i)]; continue; }
    if (!isSplitOut) { isSplitOut = true; const all = rowThrough(layers, WALKS, limitOf()); if (all) { best = all; return done(); } } // nothing left to split: looked at in full once
    const isMore = [(gap.i === 1 || !gap.at.length) && start.look(), (gap.i === layers.length - 1 || !gap.at.length) && goal.look()].some(Boolean); // a short piece, and still none: that corner is searched further
    if (!isMore) { // the same corners once more, with more places of each
      if (!best && !isFine && tools.isByRun) { isFine = true; refill(); best = rowThrough(layers, FINE_WALKS); if (globalThis.DBG) console.log('   finer', first.places.length, last.places.length, best ? 'THROUGH' : 'none'); }
      return done();
    }
    refill();
  }
  return done();
}

module.exports = { splitWay };
