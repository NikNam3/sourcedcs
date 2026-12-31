'use strict';
// Who may stand where when the deck is set: the areas the human drew, filled with the whole air wing. Pure.
//   fill({ plan, areas, wing, rnd, tries, until, isFoul })   { places: [{ type, f, r, h, area, row, on, order }], left: [types], cost }
//   `taken` [outline] ground nobody may be put on now · `more` types that come to those of `start` · `isSettled`: whoever stands where he may stays there
//   with `start` [{ type, f, r, h }], where they stand now: who stands where he may stays, and every one that has to be towed costs (the human, 2026-12-31: move less)
//   `noLift` the elevators that carry nobody now. When some go below and no other elevator is free, whoever stays on one costs his tow off it and the one back, all of them on the one that is cleared the cheapest (the human, 2026-12-31)
// Rows with their tails over the ship's side come first, one row for each stretch between two elevators, turned towards the way out; then rows with their noses at the lane; then whatever still fits.
// Back to front: a jet is only put where it can be pulled straight out past all that stand there already, so the last one in gets out first and nobody is shut in for good.
// As the human parks them (2026-12-30): straight at a straight side; two on an elevator, straight and wholly on it, nobody half on one; in the middle one row along the border of the area, all one way,
// their noses at the outer row (they are pushed out) or at the lane; at the bow's tip two turned towards each other.
// An elevator is stood on last, and so is what is painted "only when the rest is full". Type by type, so that alike stand together; the best of some hundred fillings is taken.

const G = require('../geometry.js'), { isNearer, isOver, trueFrom } = require('../outline.js'), { standsOver } = require('../opening.js');
const LONG = { FA18: [8.55, 8.5, 4.2], F14: [9.55, 9.5, 5.08], E2: [8.8, 8.8, 4.47], S3: [8.15, 8.1, 4.5] };
const HALF = { E2: [[8.8, 0.5], [8, 1.2], [2.5, 1.2], [2.5, 4.47], [-1, 4.47], [-4.5, 4.47], [-6, 3.95], [-8.8, 3.95]], F14: [[9.55, 0.2], [6, 1], [2.5, 2.3], [-1.5, 3.7], [-5.5, 5.08], [-7.5, 5.08], [-9.5, 3.5]],
  S3: [[8.15, 0.6], [7, 1.1], [2.5, 1.2], [2.5, 4.5], [-2, 4.5], [-6, 4.1], [-8.1, 4.1]], FA18: [[8.55, 0.2], [5, 1], [1.5, 1.6], [0, 4.2], [-3.5, 4.2], [-5.8, 3.3], [-8.5, 3.3]] };
const WHEELS = [[5.5, 0], [-2, 2.8], [-2, -2.8]], GAP_M = 0.8, PASS_M = 0.6, PULL_M = [2, 4, 6, 8, 11, 14], WHEEL_M = 0.6, NOSES_M = 5.6, ACROSS_M = 5, rad = (d) => d * Math.PI / 180, turn = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
const { hasTugRoom, HOOKED } = require('../crew-near.js');
/** The same rule the tow itself has: a tug on the bar before the nose, straight or turned a little. */
const isTugged = (plan, p, others) => hasTugRoom({ plan, jets: {}, teams: null }, p, others, HOOKED);
const at = (p, [x, y]) => { const c = Math.cos(rad(p.h)), s = Math.sin(rad(p.h)); return { f: p.f + x * c - y * s, r: p.r + x * s + y * c }; };
/** Nose to nose, with less between the tips than a tug on its bar needs (5.1 m) and half a metre (the human, 2026-12-31: always a few metres between such rows). */
// Whichever way the other looks: before every nose the bar (2 m) and the tug (3 by 1.8 m) have their room, half a metre from everybody.
const TUG = [[1, 0], [2.1, 0.9], [2.1, 0], [2.1, -0.9], [3.1, 0.9], [3.1, -0.9], [4.1, 0.9], [4.1, -0.9], [5.1, 0.9], [5.1, 0], [5.1, -0.9]], TUG_FREE_M = 0.5;
const isTugShut = (p, q) => { const l = LONG[p.type][0], m = at(p, [l + 3, 0]); return Math.hypot(m.f - q.f, m.r - q.r) < 14 && TUG.some(([x, y]) => trueFrom(q, at(p, [l + x, y]), 2) < TUG_FREE_M); };
const isNoseShut = (p, q) => isShutFrom(p, q) || isShutFrom(q, p) || isTugShut(p, q) || isTugShut(q, p);
const isShutFrom = (p, q) => { if (Math.abs(turn(p.h, q.h)) < 150) return false; const a = at(p, [LONG[p.type][0], 0]), b = at(q, [LONG[q.type][0], 0]), c = Math.cos(rad(p.h)), s = Math.sin(rad(p.h)), on = (b.f - a.f) * c + (b.r - a.r) * s, off = Math.abs((b.r - a.r) * c - (b.f - a.f) * s); return off < ACROSS_M && on < NOSES_M && on > -LONG[p.type][0]; };
const LEANS = [0, 15, 30, 45], FAR_M = 60, PULL_R_M = 9, SLANT = 0.15;
/** p, `m` metres on: straight, or in a curve to one side (k = 1 / radius). */
const pulled = (p, m, k) => (k ? { ...p, ...at(p, [Math.sin(m * k) / k, (1 - Math.cos(m * k)) / k]), h: p.h + m * k * 180 / Math.PI } : { ...p, ...at(p, [m, 0]) });
const COST = { spare: 30, lift: { 1: 5, 2: 40, 3: 14, 4: 4 }, shutsLift: { 1: 4, 2: 40, 3: 12, 4: 3 }, left: 100, mix: 1.2, loose: 1.5, inner: 20, before: 3, turn: 3, noseToLane: 2, alone: 14, odd: 1.5, sideways: 3, noTug: 2, tow: 9 };

/** What each quarter of a square metre of the deck is, looked up from then on: 0 beside the ship, 1 nobody stands there, 2 jets may, 3 only when the rest is full; and the elevator it is on. */
// The drawn areas are looked up once for a ship; what is `taken` for now, [outline], is painted over that.
const drawn = new WeakMap();
function groundOf(plan, areas, isFoul, taken = []) {
  const by = (k) => areas.filter(a => a.kind === k).map(a => a.outline), park = by('PARK'), spare = by('SPARE'), no = by('CLEAR'), lifts = Object.entries(plan.elevators), CELL = 0.5, F0 = -175, R0 = -50, W = 720, H = 200, EDGE_M = 0.35;
  const known = drawn.get(areas), what = known ? known.what.slice() : new Uint8Array(W * H), lift = known?.lift ?? new Uint8Array(W * H), wheels = known?.wheels ?? new Uint8Array(W * H), isAt = (o, p) => G.isInside(o, p) || G.toEdge(o, p) < EDGE_M;
  if (!known) for (let i = 0; i < W; i += 1) for (let j = 0; j < H; j += 1) {
    const p = { f: F0 + (i + 0.5) * CELL, r: R0 + (j + 0.5) * CELL }, n = i * H + j; if (!G.isInside(plan.hull, p)) continue;
    what[n] = G.isInside(plan.island, p) || no.some(o => G.isInside(o, p) && G.toEdge(o, p) > EDGE_M) ? 1 : park.some(o => isAt(o, p)) ? 2 : spare.some(o => isAt(o, p)) ? 3 : 1;
    wheels[n] = G.toEdge(plan.hull, p) >= WHEEL_M ? 1 : 0; lift[n] = Number(lifts.find(([, e]) => G.isInside(e.opening, p))?.[0] ?? 0);
  }
  if (!known) drawn.set(areas, { what: what.slice(), lift, wheels });
  for (const o of taken) { const fs = o.map(p => p[0]), rs = o.map(p => p[1]), from = (v, zero) => Math.max(0, Math.floor((v - zero) / CELL)), to = (v, zero, n) => Math.min(n - 1, Math.ceil((v - zero) / CELL)); for (let i = from(Math.min(...fs), F0); i <= to(Math.max(...fs), F0, W); i += 1) for (let j = from(Math.min(...rs), R0); j <= to(Math.max(...rs), R0, H); j += 1) if (what[i * H + j] && G.isInside(o, { f: F0 + (i + 0.5) * CELL, r: R0 + (j + 0.5) * CELL })) what[i * H + j] = 1; }
  const cell = (p) => { const i = Math.floor((p.f - F0) / CELL), j = Math.floor((p.r - R0) / CELL); return i < 0 || j < 0 || i >= W || j >= H ? 0 : i * H + j; };
  const dots = Object.fromEntries(Object.entries(HALF).map(([t, half]) => { const line = half.flatMap(([x, y], i) => { const [a, b] = half[i + 1] ?? [x, 0], n = Math.ceil(Math.hypot(a - x, b - y)); return Array.from({ length: n }, (_, k) => [x + (a - x) * k / n, y + (b - y) * k / n]); }); return [t, [[half[0][0], 0], [half.at(-1)[0], 0], ...line.flatMap(([x, y]) => [[x, y], [x, -y]])]]; }));
  /** null: it may not stand there; else { isSpare, on: elevator it stands over } */
  const may = (p) => {
    for (const w of WHEELS) if (!wheels[cell(at(p, w))]) return null;
    let isSpare = false, on = null; const c = Math.cos(rad(p.h)), s = Math.sin(rad(p.h));
    for (const [x, y] of dots[p.type]) { const n = cell({ f: p.f + x * c - y * s, r: p.r + x * s + y * c }), is = what[n]; if (is === 1) return null; if (is === 3) isSpare = true; if (lift[n]) on = String(lift[n]); }
    return isFoul(p) ? null : { isSpare, on };
  };
  may.isOnDeck = (p) => WHEELS.every(w => wheels[cell(at(p, w))]);
  may.at = (p) => what[cell(p)];
  return may;
}

/** The ship's side as a line: point and inward heading at each metre, and the elevator there. */
function sideOf(plan) {
  const out = [], h = plan.hull;
  h.forEach((a, i) => { const b = h[(i + 1) % h.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(l * 2) || 1; let deg = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI + 90; const m = { f: (a[0] + b[0]) / 2 + Math.cos(rad(deg)), r: (a[1] + b[1]) / 2 + Math.sin(rad(deg)) }; if (!G.isInside(h, m)) deg += 180; for (let k = 0; k < n; k += 1) out.push({ f: a[0] + (b[0] - a[0]) * k / n, r: a[1] + (b[1] - a[1]) * k / n, deg }); });
  const N = out.length, W = 14;
  return out.map((p, i) => { let x = 0, y = 0; for (let k = -W; k <= W; k += 1) { const d = out[(i + k + N) % N].deg; x += Math.cos(rad(d)); y += Math.sin(rad(d)); } return { ...p, deg: Math.atan2(y, x) * 180 / Math.PI, lift: Object.entries(plan.elevators).find(([, e]) => G.toEdge(e.opening, p) < 0.6 || G.isInside(e.opening, p))?.[0] ?? null }; });
}
/** Stretches of the side between elevators, the elevators among them: [{ lift, points }], going aft to forward on both sides. */
function stretches(plan) {
  const side = sideOf(plan), out = []; let from = side.findIndex((p, i) => p.lift !== side.at(i - 1).lift);
  for (let i = 0; i < side.length; i += 1) { const p = side[(from + i) % side.length], last = out.at(-1); const corner = last && Math.abs(turn(last.points.at(-1).raw ?? last.points.at(-1).deg, p.deg)) > 40; if (!last || last.lift !== p.lift || corner) out.push({ lift: p.lift, points: [p] }); else last.points.push(p); }
  return out;
}

/** The borders of the areas in the open deck, for rows in the middle: as stretches, `deg` into the area. */
function borders(plan, areas) {
  return areas.filter(a => a.kind !== 'CLEAR').flatMap(({ outline: o, kind }) => o.flatMap((a, i) => {
    const b = o[(i + 1) % o.length], long = Math.hypot(b[0] - a[0], b[1] - a[1]), m = { f: (a[0] + b[0]) / 2, r: (a[1] + b[1]) / 2 }; if (long < 12 || G.toEdge(plan.hull, m) < 1.5) return [];
    let deg = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI + 90; if (!G.isInside(o, { f: m.f + Math.cos(rad(deg)), r: m.r + Math.sin(rad(deg)) })) deg += 180;
    const beyond = { f: m.f - 3 * Math.cos(rad(deg)), r: m.r - 3 * Math.sin(rad(deg)) }; if (areas.some(x => (x.kind === 'PARK' || x.kind === kind) && G.isInside(x.outline, beyond))) return []; // between two areas that are parked on; yellow beyond green is free as long as it can be
    return [{ isInner: true, area: o, lift: null, points: Array.from({ length: Math.floor(long * 2) }, (_, k) => ({ f: a[0] + (b[0] - a[0]) * k / 2 / long, r: a[1] + (b[1] - a[1]) * k / 2 / long, deg })) }];
  }));
}
const isTip = (s) => !s.isInner && s.points.length < 70 && Math.abs(Math.cos(rad(s.points[Math.floor(s.points.length / 2)].deg))) > 0.95; // the bow's and the stern's end
/** How a row may be turned: [name, heading at point k of n with `deg` inwards]. */
// `lean`: so many degrees at the far ends of the deck, bow or stern, turned towards the way out, which is where `outF` is
function turnsOf(s, lean = 0, outF = 0) {
  const five = (h) => Math.round(h / 5) * 5, mid = s.points[Math.floor(s.points.length / 2)].deg;
  if (s.isInner) return [0, 180].flatMap(way => [0, 15, -15, 30, -30, 45, -45, 60, -60].map(x => [`${way}/${x}`, () => five(mid + way + x)]));
  const bow = (b, x) => { const isFar = Math.abs(b.f - outF) > FAR_M, to = turn(b.deg, isFar && b.f > outF ? 180 : 0); return five(b.deg + Math.sign(to) * Math.min(isFar ? lean : x, Math.abs(to))); }, isStraight = !isTip(s) && Math.abs(Math.cos(rad(mid))) < 0.1 && s.points.every(b => Math.abs(turn(b.deg, mid)) < 12), all = (isStraight ? [0] : [0, 10, 20]).map(x => [`${x}`, b => bow(b, x), `${lean}`]); // at a straight side they stand straight
  if (isTip(s)) { const [a, z] = [s.points[0], s.points.at(-1)], sign = Math.sign(turn(mid, Math.atan2(z.r - a.r, z.f - a.f) * 180 / Math.PI)); all.push(['tip', (b, k, n) => five(mid + sign * (k < n / 2 ? 28 : -28))]); }
  return all;
}
/** Where one of that type stands at each half metre of a stretch, its tail as far over the side as its wheels allow, or its end at the border: worked out once. */
function spotsOf(s, type, [name, headingOf, leaning = ''], may) {
  s.spots ??= {};
  return s.spots[`${type}${name}/${leaning}`] ??= s.points.map((b, k) => {
    const h = headingOf(b, k, s.points.length), [from, to] = s.isInner ? [LONG[type][0] - 1, LONG[type][0] + 5] : [2, 9], way = s.isInner ? b.deg : h;
    for (let t = from; t < to; t += 0.5) { const p = { type, f: b.f + t * Math.cos(rad(way)), r: b.r + t * Math.sin(rad(way)), h: ((h % 360) + 360) % 360 }, m = may(p); if (m) return { ...p, ...m }; }
    return null;
  });
}
/** Two on an elevator, side by side, straight and wholly on it; or one. */
function onElevator(plan, no, types, may) {
  const o = plan.elevators[no].opening, isPort = o.reduce((n, p) => n + p[1], 0) < 0, inner = o.map(p => p[1] * (isPort ? -1 : 1)), least = Math.min(...inner), fs = o.filter((p, i) => inner[i] < least + 2).map(p => p[0]), mid = (Math.min(...fs) + Math.max(...fs)) / 2 + (isPort ? 0 : 0.7);
  const wide = types.map(t => LONG[t][2] * 2), all = wide.reduce((a, b) => a + b, 0) + (types.length - 1) * 0.9; let f = mid - all / 2; const out = [];
  for (const [i, type] of types.entries()) { let got = null; for (let r = 36; r > 28 && !got; r -= 0.5) { const p = { type, f: f + wide[i] / 2, r: isPort ? -r : r, h: isPort ? 90 : 270 }, m = may(p); if (m && WHEELS.every(w => G.isInside(o, at(p, w)))) got = { ...p, ...m, on: no }; } if (!got) return null; out.push(got); f += wide[i] + 0.9; }
  return out;
}
/** One row along such a stretch, from the end nearest to the bow or the other one. */
function rowAlong(s, turns, isBack, types, isFree, may, isWanted = () => true) {
  const out = [], n = s.points.length;
  let i = 0;
  for (const type of types) {
    const spots = spotsOf(s, type, turns, may); let got = null;
    for (; i < n && !got; i += 1) { const p = spots[isBack ? n - 1 - i : i]; if (p && isWanted(p) && isFree(p, out)) got = p; }
    if (!got) break;
    out.push(got);
  }
  return out;
}

function fill({ plan, areas, wing, rnd = Math.random, tries = 300, until = Infinity, isFoul = () => false, taken = [], start = null, more = [], isSettled = false, noLift = [], outF = 0, keep = 1 }) {
  const usable = Object.keys(plan.elevators).filter(no => !noLift.includes(no)), overOf = (p) => usable.find(no => standsOver({ plan }, no, p)) ?? null, stays = (start ?? []).map(p => ({ ...p, over: overOf(p) })); if (start) wing = [...stays.map(p => p.type), ...more];
  const stoodOn = usable.filter(no => stays.some(p => p.over === no)), isNoneFree = stoodOn.length > 0 && stoodOn.length === usable.length;
  const may = groundOf(plan, areas, isFoul, taken), all = stretches(plan), stops = [];
  // which stretches have room at all, and for how many of each
  for (const s of all) { const row = rowAlong(s, turnsOf(s)[0], false, Array(30).fill('FA18'), (p, o) => o.every(q => !isNearer(p, q, GAP_M)), may); if (row.length) stops.push(s); }
  const middles = borders(plan, areas), liftNos = Object.keys(plan.elevators);
  const grid = [], fs = [-160, 172];
  for (const type of new Set(wing)) for (let f = fs[0]; f < fs[1]; f += 2) for (let r = -40; r < 40; r += 2) for (let h = 0; h < 360; h += 15) { const p = { type, f, r, h }; const m = may(p); if (m) grid.push({ ...p, ...m }); } // where one may stand in the open
  const lanes = (p) => { const n = at(p, [LONG[p.type][0] + 3, 0]); return [0, 1, 1, 1][may.at(n)] + (may.at(n) === 1 ? 1 : 0); }; // its nose at free deck
  for (const p of grid) { p.look = lanes(p); p.shuts = Object.entries(plan.elevators).reduce((s, [no, e]) => s + (G.toEdge(e.opening, p) < 14 && p.on !== no ? COST.shutsLift[no] * 0.4 : 0), 0); }
  let best = null, count = 0; const tops = [];
  // The places are always the same ones, so what two of them mean to each other is worked out once.
  const ids = new Map(), idOf = (p) => { if (p.id === undefined) { const k = `${p.type}${p.f.toFixed(3)},${p.r.toFixed(3)},${p.h}`; if (!ids.has(k)) ids.set(k, ids.size); p.id = ids.get(k); } return p.id; }, pairs = new Map(), pulls = new Map(), shuts = new Map(), once = (map, k, fn) => { let v = map.get(k); if (v === undefined) { if (map.size > 4e6) map.clear(); v = fn(); map.set(k, v); } return v; }, two = (p, q) => idOf(p) * 2 ** 24 + idOf(q);
  const isShutPair = (p, q) => { const d = Math.hypot(p.f - q.f, p.r - q.r); return d < 28 && once(pairs, two(p, q), () => (d < 21 && isNearer(p, q, GAP_M)) || isNoseShut(p, q)); };
  const WAYS = [1, -1].flatMap(way => [0, 1, -1].map(k => PULL_M.map(m => (p) => pulled(p, way * m, k / PULL_R_M))));
  /** The ways it can be pulled or pushed out, as bits: by the deck alone, and those another one shuts. Its tug has room before the nose whoever stands there (isNoseShut); here only that it is on the deck. */
  const pullsOf = (p) => once(pulls, idOf(p), () => (isTugged(plan, p, []) ? WAYS.reduce((n, w, i) => (w.every(at1 => may.isOnDeck(at1(p))) ? n | (1 << i) : n), 0) : 0));
  const pullsShut = (p, q) => once(shuts, two(p, q), () => WAYS.reduce((n, w, i) => (w.some(at1 => { const o = at1(p); return Math.hypot(o.f - q.f, o.r - q.r) < 21 && isNearer(o, q, PASS_M); }) ? n | (1 << i) : n), 0));
  for (let n = 0; n < tries && (n === 0 || performance.now() < until); n += 1) {
const lean = LEANS[n % LEANS.length]; count += 1; const placed = [], isFree = (p, more = []) => { for (const q of placed) if (isShutPair(p, q)) return false; for (const q of more) if (isShutPair(p, q)) return false; return true; }, groups = wing.reduce((o, t) => { (o[t] ??= []).push(t); return o; }, {}), isOut = (p, more = []) => { let free = pullsOf(p); for (const l of [placed, more]) for (const q of l) { if (!free) return false; if (Math.hypot(p.f - q.f, p.r - q.r) < 36) free &= ~pullsShut(p, q); } return free !== 0; }, names = Object.keys(groups).sort(() => rnd() - 0.5), left = Object.fromEntries(names.map(t => [t, groups[t].length]));
    const cleared = isNoneFree && !isSettled && rnd() < 0.6 ? stoodOn[Math.floor(rnd() * stoodOn.length)] : null; // nobody keeps his place on that one: they ride down or stand elsewhere
    if (start) { const most = isSettled ? 1 : [1, 1, 0.85, 0.6][n % 4]; for (const p of [...stays].sort(() => rnd() - 0.5)) { const m = rnd() < most && (cleared === null || p.over !== cleared) && may(p); if (m && (!m.isSpare || isSettled || rnd() < 0.7) && isFree(p) && (isSettled || isOut(p))) { placed.push({ side: p.side, type: p.type, f: p.f, r: p.r, h: p.h, ...m, row: 'kept', isKept: true, isMiddle: G.toEdge(plan.hull, p) > 11 }); left[p.type] -= 1; } } }
    const order = [...stops.filter(s => !s.lift).sort(() => rnd() - 0.5)], lifted = liftNos.map(lift => ({ lift })).sort((a, b) => COST.lift[a.lift] - COST.lift[b.lift]);
    let cost = 0;
    // Beside each other in the middle all look the same way; the other way only in the row across, nose to nose. Two that look opposite ways side by side are a trouble to tow.
    const isCrossed = (row) => row.some(p => placed.some(q => { if (!q.isMiddle || Math.hypot(p.f - q.f, p.r - q.r) > 24) return false; const d = Math.abs(turn(p.h, q.h)), a = Math.abs(turn(p.h, Math.atan2(q.r - p.r, q.f - p.f) * 180 / Math.PI)); return d > 15 && !(d > 150 && a < 40); }));
    // The middle stands nose to nose with the outer row, never sideways before its noses (the human).
    const isSideways = (p) => placed.some(q => !q.isMiddle && q.row !== 'inner' && Math.hypot(p.f - q.f, p.r - q.r) < 28 && Math.abs(turn(q.h, Math.atan2(p.r - q.r, p.f - q.f) * 180 / Math.PI)) < 40 && Math.abs(Math.sin(rad(turn(p.h, q.h)))) > 0.5);
    // In one area all rows are parallel, one way or nose to nose.
    const isAslant = (row, area) => placed.some(q => { if (q.area !== area) return false; const d = Math.abs(turn(row[0].h, q.h)); return d > 15 && d < 165; });
    const put = (s, i, isSpare, isLook = false) => {
      const isWanted = (p) => (isSpare || !p.isSpare) && !p.on;
      if (s.lift) { const its = names.filter(x => left[x] > 0), pairs = [...its.flatMap(a => its.filter(b => b !== a || left[a] > 1).map(b => [a, b])), ...its.map(a => [a])].sort(() => rnd() - 0.5).sort((a, b) => b.length - a.length || (a[0] === a[1] ? 0 : 1) - (b[0] === b[1] ? 0 : 1)); for (const types of pairs) { const two = onElevator(plan, s.lift, types, may); if (!two || two.some(p => p.isSpare && !isSpare) || !two.every((p, k) => isFree(p, two.slice(0, k)) && isOut(p, two.slice(0, k)))) continue; for (const p of two) { placed.push({ ...p, row: i }); left[p.type] -= 1; } return; } return; }
      let bestRow = null;
      for (const isBack of [false, true]) for (const turns of turnsOf(s, lean, outF)) for (const t of names.filter(x => left[x] > 0)) {
        const types = [...Array(left[t]).fill(t), ...names.filter(x => x !== t).flatMap(x => Array(left[x]).fill(x))], row = rowAlong(s, turns, isBack, types, (p, o) => isFree(p, o) && isOut(p, o), may, isWanted);
        if (!row.length) continue; if (s.isInner && (isCrossed(row, i) || isAslant(row, s.area) || row.some(isSideways))) continue; const filled = row.reduce((x, p) => x + LONG[p.type][2] * 2, 0), score = filled - (new Set(row.map(p => p.type)).size - 1) * 4 - (s.isInner ? Math.abs(Number(turns[0].split('/')[1])) * SLANT : turns[0] === '0' || turns[0] === 'tip' ? 0 : 1.5) - (s.isInner && row.length < 2 ? 14 : 0) - (s.isInner && turns[0].startsWith('180') ? 8 : 0) + (turns[0] === 'tip' && row.length > 1 ? 4 : 0) + rnd() * 5;
        if (!bestRow || score > bestRow.score) bestRow = { row, score, turns };
      }
      if (isLook) return bestRow?.score ?? -Infinity;
      for (const p of bestRow?.row ?? []) { placed.push({ ...p, row: i, isMiddle: s.isInner === true, area: s.area, isNoseToLane: s.isInner === true && bestRow.turns[0].startsWith('180') }); left[p.type] -= 1; }
    };
    order.forEach((s, i) => put(s, i, false));
    let open = null; // the spots in the open nobody stands at
    const near = (p, q, m) => Math.abs(p.f - q.f) < m && Math.abs(p.r - q.r) < m && Math.hypot(p.f - q.f, p.r - q.r) < m, noses = () => placed.map(q => [12, 16, 20].map(x => at(q, [x, 0])));
    const beside = (p, q) => q.row === 'inner' && q.h === p.h && near(p, q, 14) && Math.abs((p.f - q.f) * Math.cos(rad(p.h)) + (p.r - q.r) * Math.sin(rad(p.h)) + LONG[p.type][0] - LONG[q.type][0]) < 1.6;
    // By a row in the middle one stands in line with it, or goes below (the human).
    const isOffRow = (p) => { const by = placed.filter(q => q.isMiddle && near(p, q, 20)); return by.length > 0 && !by.some(q => q.h === p.h && Math.abs((p.f - q.f) * Math.cos(rad(p.h)) + (p.r - q.r) * Math.sin(rad(p.h))) < 2.5); };
    const inner = (isSpare, isOnLift) => {
      open = (open ?? grid.map(p => ({ ...p, by: 0, like: 0, odd: false }))).filter(p => isFree(p));
      for (const p of open) { p.by = placed.filter(q => near(p, q, 21)).length; p.like = placed.filter(q => beside(p, q)).length; p.odd = placed.some(q => q.row === 'inner' && q.h !== p.h && near(p, q, 30)); p.before = noses().filter(m => m.some(x => near(x, p, 7))).length; }
      for (;;) {
        let b = null;
        for (const p of open) { if (!left[p.type] || p.isSpare !== isSpare || (p.on !== null) !== isOnLift) continue; const c = (2 - p.look) * 5 + p.shuts + p.before * 3.5 - (p.like ? 2.5 : 0) + (p.odd ? 2.5 : 0) - Math.min(4, p.by) * 0.3 + rnd() * 0.4; if (!b || c < b.c) b = { p, c }; }
        if (!b || b.c > (isSpare ? 9 : 6)) return;
        if (isSideways(b.p) || isCrossed([b.p]) || isOffRow(b.p) || !isOut(b.p)) { open = open.filter(p => p !== b.p); continue; }
        const x = { ...b.p, row: 'inner' }, ahead = [12, 16, 20].map(m => at(x, [m, 0])); placed.push(x); left[x.type] -= 1;
        open = open.filter(p => isFree(p)); for (const p of open) { if (near(p, x, 21)) { p.by += 1; if (beside(p, x)) p.like += 1; } if (p.h !== x.h && near(p, x, 30)) p.odd = true; if (ahead.some(m => near(m, p, 7))) p.before += 1; }
      }
    };
    const isMore = () => Object.values(left).some(Boolean);
    const cheap = lifted.filter(s => COST.lift[s.lift] < 10), dear = lifted.filter(s => COST.lift[s.lift] >= 10);
    for (const s of cheap) if (isMore()) put(s, `lift${s.lift}`, false);
    // the longest row the middle has room for first, whichever border it stands at; then the longest that is left
    for (let k = 0, open1 = [...middles]; isMore() && open1.length; k += 1) { const by = open1.map(s => ({ s, score: put(s, k, false, true) })).filter(x => x.score > 0).sort((a, b) => b.score - a.score); if (!by.length) break; put(by[0].s, `middle${k}`, false); open1 = by.slice(1).map(x => x.s); }
    for (const s of dear) if (isMore()) put(s, `lift${s.lift}`, false);
    order.forEach((s, i) => { if (isMore()) put(s, `spare${i}`, true); }); for (const s of lifted) if (isMore()) put(s, `spare${s.lift}`, true); for (const [k, s] of middles.entries()) if (isMore()) put(s, `sparemiddle${k}`, true);
    for (const [k, s] of middles.entries()) if (isMore()) put(s, `again${k}`, true); // a second row where one side of the strip is still free
    if (isMore()) inner(false, false); if (isMore()) inner(true, false); // only who would have to go below otherwise stands alone
    for (const p of placed) cost += (p.isSpare ? COST.spare : 0) + (p.on ? (p.isSpare ? 2 : COST.lift[p.on]) : 0) + (p.row === 'inner' ? COST.inner : 0);
    for (const [i, p] of placed.entries()) for (const q of placed.slice(i + 1)) if (q.row === p.row && q.type !== p.type && Math.hypot(p.f - q.f, p.r - q.r) < 14) cost += COST.mix;
    for (const q of placed) { if (q.isMiddle) { cost += (q.isNoseToLane ? COST.noseToLane : 0) + Math.max(0, ...placed.filter(p => !p.isMiddle && Math.hypot(p.f - q.f, p.r - q.r) < 28).map(p => Math.abs(Math.sin(rad(turn(p.h, q.h)))))) * COST.sideways + (q.isKept || placed.some(p => p !== q && p.row === q.row) ? 0 : COST.alone); continue; } const m = [12, 16, 20].map(x => at(q, [x, 0])); if (placed.some(p => p !== q && m.some(x => Math.hypot(x.f - p.f, x.r - p.r) < 6))) cost += COST.before; }
    for (const p of placed) if (p.isMiddle) for (const q of placed) if (q !== p && q.row !== p.row && q.isMiddle && near(p, q, 26) && Math.abs(turn(p.h, q.h)) > 10) cost += COST.odd;
    for (const p of placed) if (p.row === 'inner' && !placed.some(q => q !== p && beside(p, q))) cost += COST.turn;
    for (const p of placed) if (!isTugged(plan, p, placed.filter(q => q !== p && Math.hypot(p.f - q.f, p.r - q.r) < 36))) cost += COST.noTug;
    if (isNoneFree) {
      for (const p of placed) if (!p.isKept && stays.some(q => q.over !== null && q.type === p.type && Math.hypot(q.f - p.f, q.r - p.r) < 1.5 && Math.abs(turn(q.h, p.h)) < 8)) p.isKept = true; // given back the place it stands at
      if (isMore()) cost += Math.min(...usable.map(no => placed.filter(p => p.isKept && overOf(p) === no).length)) * 2 * COST.tow;
    }
    if (start) cost += placed.filter(p => !p.isKept).length * COST.tow;
    cost += Object.values(left).reduce((a, b) => a + b, 0) * COST.left;
    const one = { tried: n + 1, lean, cost, places: placed.map(({ area, id, ...p }) => p), left: Object.entries(left).filter(([, x]) => x).map(([t, x]) => `${x} ${t}`) };
    if (!best || cost < best.cost) best = one;
    if (keep > 1) { tops.push(one); const its = tops.filter(x => x.lean === lean).sort((a, b) => a.cost - b.cost); if (its.length > keep) tops.splice(tops.indexOf(its.at(-1)), 1); } // the best few of each leaning: who gets out when is counted for those
  }
  if (keep > 1) return tops.sort((a, b) => a.cost - b.cost).map(b => ({ ...b, tries: count })); if (best) best.tries = count; return best;
}

module.exports = { fill, stretches, groundOf, isTugged, onElevator };
