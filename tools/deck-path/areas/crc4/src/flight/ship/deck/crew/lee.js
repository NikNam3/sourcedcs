'use strict';

// Where people on a flight deck wait and tugs are parked: beside something, never in the open (human, 2026-12-30). Pure, worked out of the deck as it is, no list of places.
//   leeOf(deck)                      [{ f, r, h, by }] places for a person beside the island, a cold jet or a weapons cart, `h` how one stands there · `by` WALL, the jet's side number, CART
//   edgeOf(plan)                     the same along the deck's edge, looking out
//   groundFor(deck, use, isInWay)    p => one who is in nobody's service may stand there: no aircraft goes there, nobody works there and no tow comes
//   besideLeaving(deck)              p => beside a jet that is about to be towed · firstPlaces(deck, ids, isGood)   { id: { f, r } } at the beginning
//   parksFor(deck, id, from, isGood) [{ f, r }] where that tug may be parked, the best first: beside something, the nearest to `from`, not all of them together · isParkedWell(deck, id, at, isGood)   it may stay where it is
// Numbers are ours.

const G = require('../geometry.js');
const { awayFrom, standingOn, beside, noseOf, roomOnDeck, NEED_M } = require('../crew-near.js');
const { TYPES } = require('../types.js');
const { isShut, isCorner } = require('../foot-way.js');
const { isInCatapultArea } = require('../catapult-area.js');

const WALL_M = 0.95, STEP_M = 1.6, EDGE_IN_M = 1.7, EDGE_STEP_M = 5, FROM_JET_M = 0.7, LEAVING_M = 4, REACH_M = 24, FIRST_M = 6;
const TUG_NEAR_M = 4.5, TUG_GRID_M = 2, BEFORE_NOSE_M = 16, BEFORE_HALF_M = 4.5, TUGS_APART_M = 4.4, TOGETHER_M = 14, TOGETHER = 9, FROM_DOOR_M = 3, OTHER_M = 5, CHOICE = 4, FROM_LANDING_M = 8, FROM_CARTS_M = 9; // so much farther he drives rather than stand beside another one

const deg = (a) => ((a * 180 / Math.PI) % 360 + 360) % 360;

/** Along an outline, `out` metres off it to the side `isGood` holds for. */
function along(outline, step, out, isGood) {
  return outline.flatMap(([f, r], i) => {
    const [f2, r2] = outline[(i + 1) % outline.length], long = Math.hypot(f2 - f, r2 - r), n = Math.floor(long / step), to = [];
    for (let k = 0; k <= n; k += 1) for (const s of [1, -1]) {
      const m = (long - n * step) / 2 + k * step, nf = s * (r2 - r) / long, nr = -s * (f2 - f) / long, p = { f: f + (f2 - f) * m / long + nf * out, r: r + (r2 - r) * m / long + nr * out };
      if (isGood(p)) to.push({ ...p, h: deg(Math.atan2(nr, nf)) });
    }
    return to;
  });
}

const WALLS = new WeakMap(), EDGES = new WeakMap(); // plan -> its places
function wallOf(plan) {
  if (!WALLS.has(plan)) WALLS.set(plan, along(plan.island, STEP_M, WALL_M, p => G.isOnDeck(plan, p) && G.toEdge(plan.island, p) > WALL_M - 0.1).map(p => ({ ...p, by: 'WALL' })));
  return WALLS.get(plan);
}
function edgeOf(plan) {
  if (!EDGES.has(plan)) EDGES.set(plan, along(plan.hull, EDGE_STEP_M, EDGE_IN_M, p => G.isOnDeck(plan, p)).map(p => ({ ...p, h: (p.h + 180) % 360, by: 'EDGE' })));
  return EDGES.get(plan);
}

/** Round a cold jet: at its nose, before and behind its wings, at its tail. */
function roundJet(jet) {
  const nose = noseOf(jet), half = TYPES[jet.type].halfWidthM;
  return [[nose + 1.1, 0.4, 180], [nose - 1.5, 2.1, 270], [nose - 1.5, -2.1, 90], [4.6, 2.9, 270], [4.6, -2.9, 90], [1, half + 1, 270], [1, -half - 1, 90], [-nose - 1.2, 0.5, 0]]
    .map(([m, s, turn]) => ({ ...beside(jet, m, s), h: (jet.h + turn + 360) % 360, by: jet.side }));
}

const known = new WeakMap(); // plan -> { key, places }: jets stand for long
function leeOf(deck) {
  const { plan } = deck, standing = standingOn(deck).filter(o => o.side && deck.jets[o.side].state === 'STANDING' && deck.jets[o.side].queue === null), key = standing.map(o => `${o.side} ${o.f} ${o.r} ${o.h}`).join('|'), had = known.get(plan);
  if (had?.key === key) return had.places;
  const carts = plan.teams.carts.flatMap(([f, r]) => [[-1.9, 0], [1.9, 0], [0, -1.9]].map(([a, b]) => ({ f: f + a, r: r + b, h: deg(Math.atan2(b, a)), by: 'CART' })));
  const places = [...wallOf(plan), ...standing.flatMap(roundJet), ...carts].filter(p => roomOnDeck(deck, p) >= 0 && standing.every(o => G.gap(o, p) > REACH_M || awayFrom(o, p) >= NEED_M.person));
  known.set(plan, { key, places });
  return places;
}

/** p => a jet or a cart stands beside it that a team has been called for, or that a pilot has: whoever has no business there leaves. */
const leaving = new WeakMap(); // deck -> its answer: it is asked for every job
function besideLeaving(deck) {
  if (!leaving.has(deck)) leaving.set(deck, besideAnyLeaving(deck));
  return leaving.get(deck);
}
function besideAnyLeaving(deck) {
  const all = standingOn(deck).filter(o => o.side && (deck.crew?.jobs[`T${o.side}`] || deck.jets[o.side].isBelow));
  const carts = Object.values(deck.teams?.carts ?? {}).filter(c => c.side !== null).flatMap(c => [c.at, c.home]);
  return (p) => all.some(o => G.gap(o, p) < REACH_M && awayFrom(o, p) < LEAVING_M) || carts.some(c => G.gap(c, p) < LEAVING_M);
}
function groundFor(deck, use, isInWay) {
  const isLeaving = besideLeaving(deck), { plan, jets } = deck, goals = Object.values(jets).filter(j => j.to && ['STANDING', 'TOWED'].includes(j.state)).map(j => ({ ...j.to, type: j.type })), standing = standingOn(deck), openings = Object.values(plan.elevators).map(e => e.opening);
  return (p, need = FROM_JET_M / 2) => !G.isInLandingArea(plan, p) && !isShut(deck, use, p) && !Object.keys(plan.catapults).some(no => isInCatapultArea(plan, { ...p, h: 0 }, no, 'FA18')) && !openings.some(o => G.isInside(o, p)) && !isCorner(plan, p)
    && [...standing, ...goals].every(o => G.gap(o, p) > REACH_M || awayFrom(o, p) >= need) && !isLeaving(p) && !isInWay(p, Math.max(NEED_M.person, need));
}

const GRIDS = new WeakMap(); // plan -> points a tug fits on
function gridOf(deck) {
  const { plan } = deck;
  if (!GRIDS.has(plan)) {
    const out = [], openings = Object.values(plan.elevators).map(e => e.opening);
    for (let f = -150; f <= 60; f += TUG_GRID_M) for (let r = -40; r <= 40; r += TUG_GRID_M) { const p = { f, r }; if (roomOnDeck(deck, p) >= NEED_M.tug && !openings.some(o => G.isInside(o, p) || G.toEdge(o, p) < FROM_DOOR_M)) out.push({ ...p, wallM: G.toEdge(plan.island, p) }); }
    GRIDS.set(plan, out);
  }
  return GRIDS.get(plan);
}
/** Straight ahead of a jet it would have to drive off first. */
const isBefore = (jet, p) => { const a = jet.h * Math.PI / 180, x = p.f - jet.f, y = p.r - jet.r, m = x * Math.cos(a) + y * Math.sin(a), s = -x * Math.sin(a) + y * Math.cos(a), nose = noseOf(jet); return m > nose && m < nose + BEFORE_NOSE_M && Math.abs(s) < BEFORE_HALF_M; };
const tugsBut = (deck, id) => Object.entries(deck.teams.tugs).filter(([x]) => x !== id).map(([, o]) => (o.way ? o.way.at(-1) : o.at));
/** Not where pilots taxi clear of the landing area, nor where the weapons carts come out. */
const isOffLane = (plan, p) => ![0, 45, 90, 135, 180, 225, 270, 315].some(d => G.isInLandingArea(plan, { f: p.f + FROM_LANDING_M * Math.cos(d * Math.PI / 180), r: p.r + FROM_LANDING_M * Math.sin(d * Math.PI / 180) })) && plan.teams.carts.every(([f, r]) => G.gap({ f, r }, p) >= FROM_CARTS_M);
/** p => a tug may be parked there: beside something, before no jet's nose, room round it. */
function fitFor(deck, id, isGood) {
  const others = tugsBut(deck, id), standing = standingOn(deck);
  return (p) => others.every(o => G.gap(o, p) >= TUGS_APART_M) && isOffLane(deck.plan, p) && ((p.wallM ?? G.toEdge(deck.plan.island, p)) <= TUG_NEAR_M || standing.some(o => G.gap(o, p) < REACH_M && awayFrom(o, p) <= TUG_NEAR_M))
    && standing.every(o => (G.gap(o, p) > REACH_M || awayFrom(o, p) >= NEED_M.tug + 0.3) && !isBefore(o, p)) && isGood(p, NEED_M.tug);
}
const isParkedWell = (deck, id, at, isGood) => fitFor(deck, id, isGood)({ f: at.f, r: at.r });
function parksFor(deck, id, from, isGood) {
  const others = tugsBut(deck, id), isFit = fitFor(deck, id, isGood);
  const costOf = (p) => G.gap(p, from) + TOGETHER * others.filter(o => G.gap(o, p) < TOGETHER_M).length;
  const out = [];
  for (const { p } of gridOf(deck).map(q => ({ p: q, cost: costOf(q) })).sort((a, b) => a.cost - b.cost)) {
    if (out.every(o => G.gap(o, p) >= OTHER_M) && isFit(p)) out.push({ f: p.f, r: p.r });
    if (out.length >= CHOICE) break;
  }
  return out;
}

/** Where they are at the beginning: { id: { f, r } } each beside something, not all at one place. */
function firstPlaces(deck, people, isGood) {
  const got = [], all = leeOf(deck).filter(p => isGood(p)), out = {};
  for (const id of people) {
    const p = all.reduce((best, q) => { const m = Math.min(FIRST_M, ...got.map(o => G.gap(o, q))); return m >= 1 && (!best || m > best.m) ? { q, m } : best; }, null);
    if (p) { got.push(p.q); out[id] = { f: p.q.f, r: p.q.r }; }
  }
  return out;
}

module.exports = { besideLeaving, firstPlaces, leeOf, edgeOf, groundFor, parksFor, isParkedWell };
