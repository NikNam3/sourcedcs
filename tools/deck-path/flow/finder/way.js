'use strict';

// The way of a jet on a tow bar over a flight deck: pulled ahead or pushed back, in curves it can take, clear of what stands there (docs/adr/0229). Pure.
//   findWay({ plan, from, to, type, others, isShut, towed, isQuick })  [[{ f, r, h }, …], …]: legs, it stands still between two; null: there is none now
//     others    [{ f, r, h, type }] all that stands there, or will · towed  [{ legs, alongM, waitsAtM }] those on their way: it meets none of them; `waitsAtM`: they wait there, and it too, `waitsAt(legs)` · isShut(p)  its middle may not come there (a landing area in use, an elevator that is down)
//     isQuick   not searched: that may take half a second
//   plainWay(q)   { legs, isMet } without the search, `isMet`: it only met a tow under way · fullWay(q)   by the search alone, whatever is under way · isOpen(q, legs)   that one can still be gone
//   isMeeting(legs, towed) · isPassed(from, towed)   none can set off from there this moment   (what no-way.js puts together; `by` and `effort` of q are way-room.js's)
//   wayOf(jet) · lengthOf(legs) · towedMs(legs)  how long it takes · alongAfter(legs, ms)  how far it is by then · along(legs, metres)  { f, r, h } so far along
// What a crew would do is tried first, the shortest first: straight out of its place, a curve, straight over the deck, a curve, and pushed back into the
// new place, or pulled into it. Only where nothing of that has room the deck is searched (way-search.js).

const { tugRoom, isSteady } = require('./way-tug.js');
const { squaresOf } = require('./squares.js');
const G = require('./geometry.js');
const { byCircles } = require('./way-circles.js');
const { byLine } = require('./way-bend.js');
const { splitWay } = require('./way-split.js');
const { roomFor, clearBetween, turn, ahead } = require('./way-room.js');
const { TURN_M, search, straighten } = require('./way-search.js');

const STEP_M = 1.5, ROUGH_M = 7;
const RADII_M = Object.freeze([TURN_M, 11, 16]);
const OUT_M = Object.freeze([0, 5, 10, 16, -6, -12, -20]);   // first straight ahead, or pushed back,
const OUT_DEG = Object.freeze([-60, -35, 35, 60]);           // or round what stands before it
const BACK_M = Object.freeze([6, 11, 17]);                   // pushed straight into its place at the end
const BACK_DEG = Object.freeze([0, 40, -40, 75, -75]);       // and before that round a curve
const LANE_M = Object.freeze([15, 35, 55, 75, 95]);          // or a long way up a narrow deck, turned round where it is wide
const PUSHED = 1.2, LEG_M = 8, TIGHT_M = 3;                  // what counts as longer: pushed instead of pulled; a stop; the tightest curves
const EVERY_MS = 2000, APART_M = 22, MEETINGS = 5;          // two tows under way are looked at so often, and never nearer; so many ways are tried for that
const TAKEN_M = 9;
const WAITS_MS = 180_000; // for so long one that waits before an elevator is counted on to stand there
const FAST_MS = 2, STOP_MS = 5000;    // metres a second; for every leg, to start and to stop

const rad = (deg) => deg * Math.PI / 180;
const mod = (deg) => ((deg % 360) + 360) % 360;

/** Round a curve from p: `deg` to the right (more than 0) or left, going ahead. */
function round(p, deg, radius) {
  const by = 2 * radius * Math.sin(rad(Math.abs(deg)) / 2), way = rad(p.h + deg / 2);
  return { f: p.f + by * Math.cos(way), r: p.r + by * Math.sin(way), h: p.h + deg };
}

const MOST_DEG = 200, MOST_ROUND_DEG = 300; // one curve, and all of them one way round: no crew tows a jet round in a circle, not even to let another one pass
const whole = (deg) => (deg > 359.5 ? 0 : deg);

/** The four ways from p to q by a curve, a straight and a curve: [{ first, straight, last, radius }], degrees and metres. */
function curvesTo(p, q, radius) {
  return [[1, 1], [-1, -1], [1, -1], [-1, 1]].flatMap(([a, b]) => {
    const middle = (o, side) => ({ f: o.f - side * radius * Math.sin(rad(o.h)), r: o.r + side * radius * Math.cos(rad(o.h)) });
    const [m, n] = [middle(p, a), middle(q, b)], apart = G.gap(m, n), across = a === b ? 0 : 2 * radius;
    if (apart < across || apart < 0.01) return [];
    const course = Math.atan2(n.r - m.r, n.f - m.f) * 180 / Math.PI + a * Math.asin(across / apart) * 180 / Math.PI;
    const first = whole(mod(a * (course - p.h))), last = whole(mod(b * (q.h - course)));
    if (Math.max(first, last) > MOST_DEG || (a === b && first + last > MOST_ROUND_DEG)) return [];
    return [{ first: a * first, straight: Math.sqrt(apart ** 2 - across ** 2), last: b * last, radius }];
  });
}

/** The places of such a way, or null at the first one where it may not be. */
function placesOf(p, { first, straight, last, radius }, stepM, isRoom) {
  const out = [], a = round(p, first, radius), b = ahead(a, straight);
  const go = (metres, at) => { const n = Math.ceil(metres / stepM); for (let i = 1; i <= n; i += 1) { const q = at(i / n); if (!isRoom(q)) return false; out.push(q); } return true; };
  const arc = (from, deg) => go(rad(Math.abs(deg)) * radius, k => ({ ...round(from, deg * k, radius), k: Math.sign(deg) / radius })); // k: how it turns there, for the tug (way-tug.js)
  return arc(p, first) && go(straight, k => ({ ...ahead(a, straight * k), k: 0 })) && arc(b, last) ? out : null;
}

const straight = (p, metres) => Array.from({ length: Math.ceil(Math.abs(metres) / STEP_M) }, (_, i, all) => ahead(p, metres * (i + 1) / Math.ceil(Math.abs(metres) / STEP_M)));

/** The ends of the pull over the deck: { at, back: the places from there back to `to`, metres }. */
function endsAt(to) {
  const pushed = BACK_M.flatMap((m) => {
    const out = [to, ...straight(to, m)], round8 = (deg) => (deg === 0 ? [] : Array.from({ length: 8 }, (_, i) => round(out.at(-1), deg * (i + 1) / 8, TURN_M)));
    const near = BACK_DEG.map(deg => ({ all: [...out, ...round8(deg)], metres: m + rad(Math.abs(deg)) * TURN_M }));
    const far = [0, 180].map(h => turn(to.h, h)).filter(deg => Math.abs(deg) < 91).flatMap((deg) => {
      const all = [...out, ...round8(deg)];
      return LANE_M.map(lane => ({ all: [...all, ...straight(all.at(-1), lane)], metres: m + rad(Math.abs(deg)) * TURN_M + lane }));
    });
    return [...near, ...far];
  });
  return [{ at: to, back: [], metres: 0 }, ...pushed.map(({ all, metres }) => ({ at: all.at(-1), back: all.slice(0, -1).reverse(), metres }))];
}

/** Where one is at each look, from so far along; one that waits somewhere on its way stays there. */
function looks(legs, fromM = 0, waitsAtM = Infinity) {
  const long = lengthOf(legs), perLook = long * EVERY_MS / Math.max(1, towedMs(legs)), out = [];
  for (let m = fromM; m < Math.min(long, waitsAtM); m += perLook) out.push(along(legs, m));
  return waitsAtM === Infinity ? out : [...out, ...Array(WAITS_MS / EVERY_MS).fill(along(legs, Math.max(fromM, waitsAtM)))];
}

const under = new WeakMap(); // the way of a tow under way -> how far it is and where it is at each look: the same for all that are asked about in one second
function looksOf(towed) {
  return towed.map(({ legs, alongM, waitsAtM }) => {
    const last = under.get(legs);
    if (last?.alongM === alongM && last.waitsAtM === waitsAtM) return last.its;
    const its = looks(legs, alongM, waitsAtM);
    under.set(legs, { alongM, waitsAtM, its });
    return its;
  });
}
/** Whether it comes near one that is under way; what has arrived stands with `others`. */
function isMeeting(legs, towed, waitsAtM) {
  if (!towed.length) return false;
  const mine = looks(legs, 0, waitsAtM), end = legs.at(-1).at(-1);
  return looksOf(towed).some(its => its.some((p, i) => G.gap(p, mine[i] ?? end) < APART_M));
}

/** Whether one that passes is so near that it would be met whatever the way: one cannot get far in so short a time. */
const isPassed = (from, towed) => looksOf(towed).some(its => its.some((p, i) => G.gap(p, from) + i * FAST_MS * EVERY_MS / 1000 < APART_M));

/** By plain curves, or null. */
function crewsWay(q) {
  const isRoom = roomFor(q), isClear = clearBetween(q), tries = [];
  let met = 0;
  const outs = [...OUT_M.map(m => ({ m, by: 0, places: straight(q.from, m) })), ...OUT_DEG.map(deg => ({ m: rad(Math.abs(deg)) * TURN_M, by: deg, places: Array.from({ length: 6 }, (_, i) => round(q.from, deg * (i + 1) / 6, TURN_M)) }))].filter(({ places }) => places.every(isRoom)), ends = endsAt(q.to).filter(e => [e.at, ...e.back].every(isRoom));
  for (const { m, by, places } of outs) for (const end of ends) for (const radius of RADII_M) {
    const start = places.at(-1) ?? q.from;
    for (const c of curvesTo(start, end.at, radius)) {
      if (Math.abs(by + c.first + c.last) > MOST_ROUND_DEG) continue;
      const pulled = c.straight + rad(Math.abs(c.first) + Math.abs(c.last)) * radius + (Math.abs(by) + Math.abs(c.first) + Math.abs(c.last)) * PER_DEG;
      tries.push({ places, m, start, end, c, cost: pulled + (m < 0 ? -m * PUSHED + LEG_M : m) + end.metres * PUSHED + (end.metres > 0 ? LEG_M : 0) + (radius === TURN_M ? TIGHT_M : 0) });
    }
  }
  // Pushed back all the way in curves, from where it stands or a little ahead of it: the same curves, driven from its new place to there and turned about.
  for (const { m, by, places } of outs.filter(o => o.m >= 0)) for (const radius of RADII_M) {
    const start = places.at(-1) ?? q.from;
    for (const c of curvesTo(q.to, start, radius)) {
      if (Math.abs(by - c.first - c.last) > MOST_ROUND_DEG) continue;
      const pushed = c.straight + rad(Math.abs(c.first) + Math.abs(c.last)) * radius + (Math.abs(by) + Math.abs(c.first) + Math.abs(c.last)) * PER_DEG / PUSHED;
      tries.push({ places, start, c, isPushed: true, cost: m + (m > 0 ? LEG_M : 0) + pushed * PUSHED + (radius === TURN_M ? TIGHT_M : 0) });
    }
  }
  for (const { places, m, start, end, c, isPushed } of tries.sort((a, b) => a.cost - b.cost)) {
    if (isPushed) {
      const back = placesOf(q.to, c, ROUGH_M, isRoom) && placesOf(q.to, c, STEP_M, isRoom);
      if (!back) continue;
      const legs = [[q.from, ...places], [start, ...back.slice(0, -1).reverse(), q.to]].filter(leg => leg.length > 1);
      if (!isClear(legs)) continue;
      if (!isMeeting(legs, q.towed, q.waitsAt?.(legs))) return legs;
      q.isMet = true;
      if ((met += 1) >= MEETINGS) return null;
      continue;
    }
    const over = placesOf(start, c, ROUGH_M, isRoom) && placesOf(start, c, STEP_M, isRoom);
    if (!over) continue;
    const pulled = [...(m < 0 ? [start] : [q.from, ...places]), ...over];
    const legs = [...(m < 0 ? [[q.from, ...places]] : []), pulled, ...(end.back.length ? [[pulled.at(-1), ...end.back]] : [])].filter(leg => leg.length > 1);
    if (!legs.length) return [[q.from, q.to]]; // it stands there
    if (!isClear(legs)) continue;
    if (!isMeeting(legs, q.towed, q.waitsAt?.(legs))) return legs;
    q.isMet = true;
    if ((met += 1) >= MEETINGS) return null;
  }
  return null;
}

/** By the search; what is left at its end, less than a cell, is spread over the way. The tows under way are not looked at. */
function searchedWay(q) {
  const isClear = clearBetween(q), steps = search(q); // to look at every half metre of all ways takes long: only where the first one comes too near
  const way = steps && (smoothed(q, steps, isClear) ?? smoothed(q, search(q, isClear), isClear));
  if (steps && !way) q.isGivenUp = true; // there is one by the cells, only not a smooth one
  return way;
}

function smoothed(q, steps, isClear) {
  if (!steps || steps.length < 2) return steps && [[q.from, q.to]];
  const end = steps.at(-1).p, off = { f: q.to.f - end.f, r: q.to.r - end.r, h: turn(end.h, q.to.h) }, last = steps.length - 1;
  const at = steps.map(({ p }, i) => ({ f: p.f + off.f * i / last, r: p.r + off.r * i / last, h: p.h + off.h * i / last }));
  const legs = [], isRoom = roomFor(q);
  for (let i = 1; i <= last; i += 1) {
    if (i === 1 || steps[i].way !== steps[i - 1].way) legs.push({ isPushed: steps[i].way < 0, places: [at[i - 1]] });
    legs.at(-1).places.push(at[i]);
  }
  const ways = [legs.map(({ isPushed, places }) => straighten(places, isPushed, isRoom)), legs.map(({ places }) => places)];
  return ways.find(isClear) ?? null;
}

const cm = (v) => Math.round(v * 100) / 100;
const rounded = (legs) => legs && legs.map(leg => leg.map(p => ({ f: cm(p.f), r: cm(p.r), h: cm(mod(p.h)) })));
const isTaken = (q) => { const there = q.others.find(o => G.gap(o, q.to) < TAKEN_M); if (there) q.by?.add(there); return there !== undefined; };

/** What a crew would do. */
function plainWay(q) {
  if (isTaken(q)) return { legs: null, isMet: false };
  const asked = { towed: [], ...q, isMet: false }, legs = crewsWay(asked);
  return { legs: rounded(legs), isMet: legs === null && asked.isMet };
}
const halfWays = new WeakMap(); // others, one array for all places asked about in one question -> { of, way, by } to the open deck
function halfWay(q, open) {
  const of = JSON.stringify([q.from, q.type]), last = halfWays.get(q.others);
  const its = last?.of === of && last.isShut === q.isShut ? last : { of, isShut: q.isShut, by: new Set() };
  if (its !== last) { its.way = searchedWay({ ...q, to: open, by: its.by }); if (!(q.effort?.left <= 0)) halfWays.set(q.others, its); }
  for (const o of its.by) q.by?.add(o);
  return its.way;
}
/** By way of the open deck, where the search for all of it in one was given up. */
function openWay(q) {
  if (!q.plan.open) return null; // the hangar has no such place
  const [f, r, h] = q.plan.open, open = { f, r, h };
  if (q.isShut(open) || isTaken({ ...q, to: open })) return null;
  const out = halfWay(q, open), on = out && searchedWay({ ...q, from: open });
  return on && [...out, ...on];
}
const turnOf = (places) => places.slice(1).reduce((sum, p, i) => sum + Math.abs(turn(places[i].h, p.h)), 0);
const PER_DEG = 0.15, LOOKS = 14, ROUNDS = 3; // metres one degree of turning counts; so many places of a leg are tried as ends of a plain curve
/** A searched way goes from cell to cell and snakes: wherever a plain curve has room between two places of a leg it takes that. */
function shortened(q, legs) {
  const isRoom = roomFor(q), isClear = clearBetween(q);
  const isBack = ([a, b]) => (b.f - a.f) * Math.cos(rad(a.h)) + (b.r - a.r) * Math.sin(rad(a.h)) < 0;
  const costOf = (places) => G.lengthOf(places) + turnOf(places) * PER_DEG;
  return legs.map((leg0) => {
    let leg = leg0;
    const pushed = leg.length > 1 && isBack(leg);
    for (let n = 0; n < ROUNDS; n += 1) {
      const before = costOf(leg), marks = [...new Set(Array.from({ length: LOOKS + 1 }, (_, i) => Math.round((leg.length - 1) * i / LOOKS)))], pairs = marks.flatMap((a, i) => marks.slice(i + 1).map(b => [a, b])).sort(([a, b], [c, d]) => (d - c) - (b - a));
      let best = null;
      for (const [a, b] of pairs) {
        if (best) break;
        const [from, to] = pushed ? [leg[b], leg[a]] : [leg[a], leg[b]], has = costOf(leg.slice(a, b + 1));
        const tries = RADII_M.flatMap(radius => curvesTo(from, to, radius)).map(c => ({ c, cost: c.straight + rad(Math.abs(c.first) + Math.abs(c.last)) * c.radius + (Math.abs(c.first) + Math.abs(c.last)) * PER_DEG })).filter(t => t.cost < has - 1.5).sort((x, y) => x.cost - y.cost);
        for (const { c } of tries) {
          const over = placesOf(from, c, ROUGH_M, isRoom) && placesOf(from, c, STEP_M, isRoom);
          if (!over) continue;
          const part = pushed ? [leg[a], ...over.slice(0, -1).reverse(), leg[b]] : [leg[a], ...over.slice(0, -1), leg[b]];
          if (isClear([part])) { best = [...leg.slice(0, a), ...part, ...leg.slice(b + 1)]; break; }
        }
      }
      if (!best || costOf(best) > before - 1) break;
      leg = best;
    }
    return leg;
  });
}
const HYBRID = Object.freeze({ most: Number(process.env.M ?? 400), after: Number(process.env.A ?? 80) }); // places looked at from one end, and so many more once there is a way, for a shorter one
/** Searched only out of the narrow place, from the start or from the goal, and by a plain curve from there. */
function hybridWay(q0) {
  const q = { ...q0, effort: undefined }, isRoom = roomFor(q), isClear = clearBetween(q);
  let best = null;
  const priceOf = (legs) => legs.reduce((sum, leg) => sum + (G.lengthOf(leg) + turnOf(leg) * PER_DEG) * (isPushedLeg(leg) ? PUSHED : 1) + LEG_M, 0);
  const grouped = (steps) => { const legs = []; steps.forEach(({ p, way }, i) => { if (i === 0) return; if (i === 1 || way !== steps[i - 1].way) legs.push([steps[i - 1].p]); legs.at(-1).push(p); }); return legs; };
  const joined = (a, b) => { const x = a.at(-1), y = b[0]; return x && y && isPushedLeg(x) === isPushedLeg(y) ? [...a.slice(0, -1), [...x, ...y.slice(1)], ...b.slice(1)] : [...a, ...b]; };
  const back = (legs) => legs.map(leg => leg.slice().reverse()).reverse();
  for (const isBackward of [false, true]) {
    const goal = isBackward ? q.from : q.to, ends = (isBackward ? [{ at: goal, back: [], metres: 0 }] : endsAt(goal)).filter(e => [e.at, ...e.back].every(isRoom));
    let foundAt = 0;
    const shot = (p, way, cost, stepsOf, n) => {
      if (foundAt && n - foundAt > HYBRID.after) return true;
      const tries = [];
      for (const radius of RADII_M) {
        // ahead to one of the ends; or by the same curves the other way about
        for (const end of ends) for (const c of curvesTo(p, end.at, radius)) tries.push({ c, end, isAhead: true, cost: (c.straight + rad(Math.abs(c.first) + Math.abs(c.last)) * radius + (Math.abs(c.first) + Math.abs(c.last)) * PER_DEG) * (isBackward ? PUSHED : 1) + end.metres * PUSHED });
        for (const c of curvesTo(goal, p, radius)) tries.push({ c, isAhead: false, cost: (c.straight + rad(Math.abs(c.first) + Math.abs(c.last)) * radius + (Math.abs(c.first) + Math.abs(c.last)) * PER_DEG) * (isBackward ? 1 : PUSHED) });
      }
      const limit = best ? best.cost - cost : Infinity;
      for (const t of tries.filter(x => x.cost < limit).sort((a, b) => a.cost - b.cost).slice(0, 24)) {
        const start = t.isAhead ? p : goal, over = placesOf(start, t.c, ROUGH_M, isRoom) && placesOf(start, t.c, STEP_M, isRoom);
        if (!over) continue;
        const rest = t.isAhead ? [[p, ...over], ...(t.end.back.length ? [[over.at(-1) ?? p, ...t.end.back]] : [])] : [[p, ...over.slice(0, -1).reverse(), goal]];
        const out = joined(grouped(stepsOf()), rest.filter(leg => leg.length > 1)), legs = isBackward ? back(out) : out;
        if (!legs.length || !isClear(legs)) continue;
        const price = priceOf(legs);
        if (!best || price < best.cost) best = { cost: price, legs };
        foundAt ||= n;
        break;
      }
      return false;
    };
    search(isBackward ? { ...q, from: q.to, to: q.from } : q, isClear, { shot, isBackward, most: HYBRID.most });
    if (best && process.env.ONE) break;
  }
  return best && best.legs;
}
const isPushedLeg = ([a, b]) => (b.f - a.f) * Math.cos(rad(a.h)) + (b.r - a.r) * Math.sin(rad(a.h)) < 0;
function fullWay(q) {
  if (isTaken(q)) return null;
  const asked = { ...q, isGivenUp: false };
  const tools = { curvesTo, placesOf, endsAt, turnOf, RADII_M, ROUGH_M, STEP_M, PUSHED, PER_DEG, LEG_M }, met = splitWay(q, tools) ?? splitWay(q, { ...tools, isByRun: true }), quick = met ?? hybridWay(q), found = quick ?? searchedWay(asked) ?? (asked.isGivenUp ? openWay(q) : null), way = rounded(found && shortened({ ...q, effort: undefined }, found));
  q.how = met ? 'split' : quick ? 'hybrid' : 'search';
  q.isUnsure = !way && asked.isGivenUp; // nobody knows whether there is none
  return way;
}
/** Whether a way found before can still be gone. */
const isOpen = (q, legs) => legs.every(leg => leg.every(roomFor(q))) && clearBetween(q)(legs);

function findWay(q) {
  const { legs, isMet } = plainWay(q);
  if (legs || isMet || q.isQuick) return legs;
  const full = fullWay(q);
  return full && isMeeting(full, q.towed ?? [], q.waitsAt?.(full)) ? null : full;
}

const lengthOf = (legs) => legs.reduce((sum, leg) => sum + G.lengthOf(leg), 0);
const towedMs = (legs) => lengthOf(legs) / FAST_MS * 1000 + legs.length * STOP_MS;

/** The one a jet is towed over; stored before there were ways: straight there. */
const wayOf = (jet) => jet.way ?? [[jet.at, jet.to]];
/** How far along after so long. */
const alongAfter = (legs, ms) => Math.min(lengthOf(legs), lengthOf(legs) * ms / Math.max(1, towedMs(legs)));

function along(legs, metres) {
  let left = metres;
  for (const leg of legs) for (let i = 1; i < leg.length; i += 1) {
    const [p, q] = [leg[i - 1], leg[i]], long = G.gap(p, q);
    if (left <= long && long > 0) { const k = left / long; return { f: p.f + (q.f - p.f) * k, r: p.r + (q.r - p.r) * k, h: ((p.h + turn(p.h, q.h) * k) % 360 + 360) % 360 }; }
    left -= long;
  }
  return { ...legs.at(-1).at(-1) };
}

/** The same, and `log.last` { who, f, r } is what was in the way last: for the page that shows it. */
function toldBy(log, one, rest) {
  const by = new Set(), q = { ...one, by }, isRoom = roomFor(q), isClear = clearBetween(q), isBare = roomFor({ ...one, by: undefined, isShut: () => false });
  return { ...rest, log,
    isRoom: (p) => { by.clear(); const is = isRoom(p); if (!is) log.last = { who: by.size ? [...by][0].id : isBare(p) ? 'TUG' : 'EDGE', f: p.f, r: p.r, h: p.h }; return is; },
    isClear: (legs) => { by.clear(); const is = isClear(legs); if (!is) log.last = { who: by.size ? [...by][0].id : 'EDGE' }; return is; } };
}

const END_K = [0, 7, 9, 11, 16].flatMap(m => (m ? [1 / m, -1 / m] : [0])); // how it may turn at its start and in its place
/** The tug all along a way that carries no `k`: from how it turns between two places. */
const isTugAlong = (isTug, legs) => legs.every(leg => leg.every((b, i) => { if (!i) return true; const a = leg[i - 1], by = turn(a.h, b.h), m = G.gap(a, b), h = rad(a.h + by / 2); if (m < 0.05) return true; const k = Math.max(-1 / TURN_M, Math.min(1 / TURN_M, rad(by) / m * ((b.f - a.f) * Math.cos(h) + (b.r - a.r) * Math.sin(h) < 0 ? -1 : 1))); return isTug({ ...b, k }) && isTug({ ...a, k }); }));

/** Along the line (way-circles.js), always. Only what was searched is smoothed; turns and straights are smooth. */
function lineWay(q) {
  const squares = squaresOf(q.others), isTug = tugRoom({ ...q, squares }), one = { ...q, effort: undefined, squares, isTug }; for (const [n, e] of [q.from, q.to].entries()) if (!END_K.some(k => isTug({ ...e, k }))) return { legs: null, notes: { why: n ? 'NO_TUG_ROOM_GOAL' : 'NO_TUG_ROOM_START', searches: 0, by: {} } };
  const near = (from, to) => hybridWay({ ...one, from, to }), count = { searches: 0, by: {} }, tools = { ...(q.log ? toldBy(q.log, one, { curvesTo, placesOf, near }) : { isRoom: roomFor(one), isClear: clearBetween(one), curvesTo, placesOf, near }), isNearRoom: roomFor({ ...one, apart: 0.55 }), smooth: (legs) => { const all = shortened(one, legs); return isTugAlong(isTug, all) && isSteady(all) ? all : legs; }, isTug, count }, found = (process.env.OLD ? byLine : byCircles)(one, tools);
  found.notes = { ...found.notes, ...count };
  return { ...found, raw: found.legs, legs: rounded(found.legs && (found.isSmooth ? found.legs : shortened(one, found.legs))) };
}

/** Whether the tug still has its room along a way found before. */
const isTugOpen = (q, legs) => isTugAlong(tugRoom({ ...q, squares: squaresOf(q.others) }), legs);

module.exports = { curvesTo, placesOf, lineWay, isTugOpen, FAST_MS, findWay, plainWay, fullWay, isOpen, isMeeting, isPassed, wayOf, lengthOf, towedMs, alongAfter, along };
