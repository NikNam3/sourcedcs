'use strict';

// Where each one goes for a step of a job (flows.json's `where`), on the deck as it is. Pure. A place is a point; whether one gets there is walk.js's.
//   goalsFor(deck, use, now, id, job)   { member: { f, r } or null } for the step it is at, those who go ahead for the next one with them; null: there is no room for him now
//   rackOf(deck, id, job, goals)   { rack, bar } for a job whose step sends it to a rack: the one they go to, and which bar they take there
//   unitOf(deck, side) · placeOfJet(deck, side)   { f, r, h, type, side }, a pilot's where he is

const G = require('../geometry.js');
const M = require('../movers.js');
const C = require('../crew-room.js');
const { needOf, awayFrom, standingOn, roomOnDeck, beside, apart, noseOf, NEED_M } = require('../crew-near.js');
const { at, eachNear } = require('../foot-grid.js');
const { reachedOn } = require('./reached.js');
const { groundFor, parksFor } = require('./lee.js');
const { pastimeGoals, isPastime } = require('./pastimes.js');
const { TYPES, typeOf } = require('../types.js');
const { stepOf, directorsOf } = require('./state.js');
const { barOfJob, racksWith, racksWithRoom, typeOfMost } = require('./bars.js');
const { lineAhead } = require('./sweep.js');
const { whoOf } = require('./kinds.js');

const NEAR_M = 24, FAR_M = 45, ALONG_M = Object.freeze([4, 6, 2, 0, 8, 10, -3, -8]), OUT_M = Object.freeze([0, 1.5, 3]);
const FUEL_AT = Object.freeze([{ role: 'HANDLER', m: 0, r: 0 }, { role: 'HANDLER', m: -1.6, r: 0.3 }]), CART_AT = Object.freeze([{ role: 'CART', m: 0, r: 0 }]);
const ROUND_TUG = Object.freeze([[0, -2.8], [-2.6, -2.4], [2.6, -2.4], [0, 2.8], [-3.4, 0], [3.4, 0], [-2.6, 2.4], [2.6, 2.4]]), ROUND_CART = Object.freeze([[-1.9, 0.6], [-1.9, -0.6], [1.9, 0.6], [1.9, -0.6], [0.6, -1.9], [-0.6, -1.9]]);
const LANDING = Object.freeze({ watch: 'P41', hook1: 'P45', hook2: 'P46', lso1: 'P43', lso2: 'P44' });
const ROUND_RACK = Object.freeze([1.4, 2.2, 3.2].flatMap(m => [0, 45, -45, 90, -90, 135, -135, 180].map(d => [m * Math.cos(d * Math.PI / 180), m * Math.sin(d * Math.PI / 180)])));
const AT_BAR = Object.freeze([[1.3, 1.2], [1.3, -1.2], [1.3, 2], [1.3, -2], [0.3, 1.5], [0.3, -1.5], [2.2, 2.4], [2.2, -2.4], [-1, 2], [-1, -2], [3.5, 3], [3.5, -3]]); // from the tip of the nose, beside the bar

const point = ([f, r]) => ({ f, r });
const unitOf = (deck, side) => deck.units.find(u => u.unit === deck.jets[side]?.unit) ?? null;
function placeOfJet(deck, side) {
  const jet = deck.jets[side], u = jet?.state === 'OUT' ? unitOf(deck, side) : null;
  return u ? { f: u.f, r: u.r, h: u.h ?? 0, type: typeOf(u.type) ?? 'F14', unit: u.unit, side } : jet?.at ? { ...jet.at, type: jet.type, side } : null;
}

/** The nearest place to the jet one of that size gets to: what he brings is carried from there, where others stand all round it. */
function nearestTo(jet, isReached, isOpen, role) {
  const cells = [];
  eachNear(jet, FAR_M, (i) => { const p = at(i), m = G.gap(p, jet); if (m <= FAR_M) cells.push({ p, m }); });
  return cells.sort((a, b) => a.m - b.m).find(({ p }) => isReached(p) && isOpen(p, role))?.p ?? null;
}

/** p, role => nobody at work, no aircraft and no tow is there. */
function openAt(deck, now, own, isSecuring = false) {
  const standing = standingOn(deck), comesBy = isSecuring ? C.sweeper(deck, now, null, undefined, true) : C.sweeper(deck, now), here = C.placesOf(deck, now), { people, tools } = deck.crew;
  const others = M.allOf(deck.teams).filter(([id, m]) => !own.includes(id) && m.side !== null).map(([id, m]) => ({ p: (people[id] ?? tools[id]).goal ?? (M.isMoving(m, now) ? m.way.at(-1) : here[id]), role: m.role }));
  return (p, role) => roomOnDeck(deck, p) >= (role === 'HANDLER' || role === 'DIRECTOR' ? 0 : needOf({ role }) - NEED_M.person) && standing.every(o => G.gap(o, p) > NEAR_M || awayFrom(o, p) >= needOf({ role })) && others.every(o => G.gap(o.p, p) >= apart(o.role, role)) && !comesBy(p, needOf({ role }));
}

/** Places beside a jet with room for each of `sizes`, on one side of it, or null. */
function sidePosts(jet, isOpen, sizes) {
  const half = (TYPES[jet.type] ?? TYPES.FA18).halfWidthM;
  for (const out of OUT_M) for (const s of [1, -1]) for (const m of ALONG_M) {
    const posts = sizes.map(({ role, m: dm, r }) => beside(jet, m + dm, s * ((m >= 4 || m <= -7 ? 2.4 : half) + out + (role === 'CART' ? NEED_M.cart : NEED_M.person) + 0.2 + r)));
    if (posts.every((p, i) => isOpen(p, sizes[i].role))) return posts;
  }
  return null;
}

/** Each of them the first open one of the list, no two the same. */
function shared(ids, list, isOpen, role = 'HANDLER') {
  const got = [], out = {};
  for (const id of ids) { out[id] = list.find(p => isOpen(p, role) && got.every(q => G.gap(p, q) >= apart(role, role))) ?? null; if (out[id]) got.push(out[id]); }
  return out;
}
const none = (ids) => Object.fromEntries(ids.map(id => [id, null]));
const named = (ids, list) => Object.fromEntries(ids.map((id, i) => [id, list?.[i] ?? null]));

/** The nearest place at the deck's edge, for the hose. */
function edgeNear(deck, from, isOpen) {
  const { hull } = deck.plan; let best = null;
  hull.forEach(([f, r], i) => { const [f2, r2] = hull[(i + 1) % hull.length], long = Math.hypot(f2 - f, r2 - r); for (let m = 0; m < long; m += 1.5) { const k = m / long, q = { f: (f + (f2 - f) * k) * 0.99, r: (r + (r2 - r) * k) * 0.965 }; if (roomOnDeck(deck, q) >= 0.2 && isOpen(q, 'HANDLER') && (!best || G.gap(q, from) < G.gap(best, from))) best = q; } });
  return best;
}
const atJet = (deck, job, jet, tug, now) => C.postsAt(deck, jet, { tug, people: [job.posts.director, job.posts.chocks1, job.posts.chocks2] }, now, reachedOn(deck));
const chockMen = ({ posts }) => [posts.chocks1, posts.chocks2];
/** Beside the bar at a jet's nose, clear of the tug and the director of the same team; else as near as one gets. */
function atBar({ deck, now, ids, jet, tug, job, isOpen }) {
  if (!jet) return none(ids);
  const here = C.placesOf(deck, now), own = [[tug, 'TUG'], [job.posts.director, 'DIRECTOR']].filter(([id]) => id).map(([id, role]) => ({ p: here[id], role })), isReached = reachedOn(deck);
  const isGood = (p, role) => isReached(p) && isOpen(p, role) && own.every(o => G.gap(o.p, p) >= apart(o.role, role)), nose = beside(jet, noseOf(jet) + 1, 0);
  return shared(ids, [...AT_BAR.map(([m, r]) => beside(jet, noseOf(jet) + m, r)), nearestTo(nose, isReached, isGood, 'HANDLER')].filter(Boolean), isGood);
}
/** One on each side beside the main wheels, never under the wing. */
function atWheels({ deck, ids, jet, isOpen }) {
  if (!jet) return none(ids);
  const isReached = reachedOn(deck), isGood = (p, role) => isReached(p) && isOpen(p, role), got = {};
  ids.forEach((id, i) => { const s = i ? -1 : 1; Object.assign(got, shared([id], [...C.handlerPosts(jet, s), ...C.handlerPosts(jet, -s)], (p, role) => isGood(p, role) && Object.values(got).every(q => !q || G.gap(p, q) >= apart(role, role)))); });
  return got;
}
const roundTug = ({ deck, tug, now, ids, isOpen }) => { const p = M.placeOf(deck.crew.tools[tug], now); return shared(ids, ROUND_TUG.map(([f, r]) => ({ f: p.f + f, r: p.r + r })), isOpen); };
/** The racks they could go to, the nearest first: to where the bar is needed, or to where they are with it. */
function racksFor({ deck, now, job, jet, tug, flow }) {
  const men = M.placeOf(deck.crew.people[job.posts.chocks1], now), at = jet ?? (tug ? M.placeOf(deck.crew.tools[tug], now) : men);
  return flow === 'AWAY' ? racksWithRoom(deck, men) : racksWith(deck, jet?.type ?? typeOfMost(deck.jets), at).map(x => x.rack);
}
/** Two beside the nearest of those racks that has room for them. */
function atRack(q) {
  const isReached = reachedOn(q.deck), isGood = (p, role) => isReached(p) && q.isOpen(p, role), bar = barOfJob(q.deck.crew, q.id)?.[1], all = Number.isInteger(bar?.rack) ? [bar.rack] : racksFor(q);
  for (const rack of all) { const [f, r] = q.deck.plan.teams.racks[rack], out = shared(q.ids, ROUND_RACK.map(([a, b]) => ({ f: f + a, r: r + b })), isGood); if (Object.values(out).every(Boolean)) return out; }
  return none(q.ids);
}
/** Which rack those places are at. */
function rackOf(deck, id, job, goals) {
  const { flow, step } = stepOf(job) ?? {}, p = goals[job.posts.chocks1], b = barOfJob(deck.crew, id)?.[1];
  if (step !== 'toRack' || !p || Number.isInteger(b?.rack)) return null;
  const rack = deck.plan.teams.racks.map(([f, r], i) => ({ i, m: G.gap({ f, r }, p) })).sort((x, y) => x.m - y.m)[0].i, jet = job.kind === 'HOT' ? null : placeOfJet(deck, job.about);
  return { rack, bar: flow === 'AWAY' ? barOfJob(deck.crew, id)?.[0] ?? null : racksWith(deck, jet?.type ?? typeOfMost(deck.jets), p).find(x => x.rack === rack)?.bar ?? null };
}

const AT = Object.freeze({
  T: (q) => (q.step === 'connect' ? atBar(q) : q.jet ? atJet(q.deck, q.job, q.jet, q.tug, q.now) : none(q.ids)), // they wait there for the tug, which comes to the nose
  SAFE: (q) => (q.step === 'letGo' ? atBar(q) : atWheels({ ...q, ids: chockMen(q.job) })),
  PUT: (q) => (q.step === 'on' ? atBar(q) : {}),
  BAR: (q) => (q.step !== 'bring' ? atRack(q) : q.job.kind === 'HOT' ? roundTug(q) : atBar(q)),
  AWAY: (q) => atRack(q),
  U: ({ deck, job, jet, isOpen }) => { const isReached = jet && reachedOn(deck); return named([job.posts.hose, job.posts.port], jet && sidePosts(jet, (p, role) => isReached(p) && isOpen(p, role), FUEL_AT)); },
  HOSE: ({ deck, ids, jet, now, job, isOpen }) => named(ids, [edgeNear(deck, jet ?? M.placeOf(deck.teams.people[job.posts.hose], now), isOpen)]),
  L: ({ deck, now, job, step, jet, isOpen }) => {
    const cart = deck.crew.tools[job.tools.CART], here = M.placeOf(cart, now), hands = [job.posts.loader1, job.posts.loader2], isReached = step === 'home' || !jet ? null : reachedOn(deck, NEED_M.cart, here);
    const to = step === 'home' ? cart.home : jet && (sidePosts(jet, (p, role) => isReached(p) && isOpen(p, role), CART_AT)?.[0] ?? nearestTo(jet, isReached, isOpen, 'CART'));
    return { [job.tools.CART]: to ?? null, ...(step === 'home' ? {} : shared(hands, ROUND_CART.map(([f, r]) => ({ f: here.f + f, r: here.r + r })), isOpen)) };
  },
  G: ({ job, jet, isOpen, step }) => {
    const all = directorsOf(job), g = job.guide;
    if (step === 'before') return jet ? shared(all.slice(0, 1), [[8, 3], [8, -3], [12, 4], [12, -4], [6, 5], [6, -5]].map(([m, r]) => beside(jet, noseOf(jet) + m, r)), isOpen, 'DIRECTOR') : none(all.slice(0, 1));
    return Object.fromEntries(all.map((id, j) => { let i = j; while (g && i < g.i) i += all.length; return [id, g?.posts[i] ?? null]; })); // null: he has had him for the last time. Each has every so-manieth stretch
  },
  N: (q) => { // the two who take the bar off go to it with him
    const { ids, jet, isOpen, job, step } = q, men = chockMen(job);
    if (step === 'chocks') return atWheels(q);
    if (step === 'barOff') return atBar({ ...q, ids: men });
    return jet ? shared([job.posts.captain, ...(step === 'nose' || step === null ? men : [])], [[6, 4], [6, -4], [8, 3], [8, -3], [4, 6], [4, -6], [11, 3], [11, -3], [14, 0], [2, 8], [2, -8]].map(([m, r]) => beside(jet, noseOf(jet) + m, r)), isOpen) : none(ids);
  },
  V: (q) => { // before his nose, and beside his wheels already
    const { deck, isOpen, job, step } = q, { captain, chocks } = job.posts, to = job.guide?.to ?? q.jet, men = to ? atWheels({ ...q, ids: [chocks], jet: to }) : none([chocks]);
    if (step === 'chocks' || !to) return { ...(to ? {} : none([captain])), ...men };
    const isFree = (p, role) => isOpen(p, role) && (!men[chocks] || G.gap(men[chocks], p) >= apart(role, role)), isReached = reachedOn(deck), list = [[6, 4], [6, -4], [8, 3], [8, -3], [4, 6], [4, -6], [11, 3], [11, -3]].map(([m, r]) => beside(to, noseOf(to) + m, r));
    return { ...shared([captain], [...list, nearestTo(beside(to, noseOf(to) + 6, 0), isReached, isFree, 'HANDLER')].filter(Boolean), isFree), ...men };
  },
  S: ({ deck, job }) => Object.fromEntries(['shooter', 'director', 'white1', 'white2', 'green1', 'green2'].map((p, i) => [job.posts[p], point(deck.plan.teams.stations[job.about][i])])),
  R: ({ deck, job, ids, step, jet, isOpen }) => (step === 'toHook' ? shared(ids, [[-noseOf(jet ?? {}) - 4, 3], [-noseOf(jet ?? {}) - 4, -3], [-noseOf(jet ?? {}) - 6, 0]].map(([m, r]) => jet && beside(jet, m, r)).filter(Boolean), isOpen)
    : Object.fromEntries(Object.entries(job.posts).map(([p, id]) => [id, point(deck.plan.teams.landing[LANDING[p]])]))),
  HOT: (q) => { const { deck, use, now, tug, step } = q, t = deck.crew.tools[tug]; return step === 'place' || step === null ? { [tug]: parksFor(deck, tug, t.home, groundFor(deck, use, C.sweeper(deck, now, null, Infinity)))[0] ?? null } : roundTug(q); },
  FOD: ({ deck, ids, step, isOpen, now }) => lineAhead(deck, ids, step !== 'walk', (isReached => (p, role) => isReached(p) && isOpen(p, role))(reachedOn(deck)), now),
  ELEV: ({ deck, job, ids, isOpen }) => {
    const { opening } = deck.plan.elevators[job.about], list = opening.flatMap(([f, r], i) => { const [f2, r2] = opening[(i + 1) % opening.length], long = Math.hypot(f2 - f, r2 - r), out = []; for (let m = 1; m < long; m += 2) for (const s of [1.6, -1.6, 2.6, -2.6]) out.push({ f: f + (f2 - f) * m / long + s * (r2 - r) / long, r: r + (r2 - r) * m / long - s * (f2 - f) / long }); return out; });
    return shared(ids, list.filter(p => !G.isInside(opening, p) && G.toEdge(opening, p) > 1.2), isOpen);
  },
  WATCH: ({ deck, job, ids, isOpen }) => { const to = deck.jets[job.about]?.to, jet = to && { ...to, type: deck.jets[job.about].type }, out = jet && TYPES[jet.type].halfWidthM; return jet ? shared(ids, [3, 5, 7].flatMap(m => [1, -1].flatMap(s => [0, 5, -5, 9, -9].map(a => beside(jet, a, s * (out + m))))), isOpen) : none(ids); },
  CRASH: ({ ids, jet, isOpen }) => (jet ? shared(ids, [18, 22, 26].flatMap(m => [0, 30, -30, 60, -60, 90, -90, 180].map(d => { const a = d * Math.PI / 180; return { f: jet.f + m * Math.cos(a), r: jet.r + m * Math.sin(a) }; })), isOpen) : none(ids)),
});

function goalsFor(deck, use, now, id, job) {
  const f = stepOf(job), flow = f && AT[f.flow] ? f.flow : job.kind, ids = f?.who ? whoOf(job, f.who) : Object.values(job.posts), tug = job.tools.TRACTOR ?? null;
  if (isPastime(job)) return pastimeGoals(deck, id, job, f.step, groundFor(deck, use, C.sweeper(deck, now, null, Infinity)), now);
  const own = [...Object.values(job.posts), ...Object.values(job.tools)], isJet = !['S', 'R', 'HOT', 'FOD', 'ELEV'].includes(job.kind), jet = isJet ? placeOfJet(deck, job.about) : null;
  return AT[flow]({ deck, use, now, id, job, ids, tug, jet, flow, step: f?.step ?? null, isOpen: openAt(deck, now, own, flow === 'SAFE') });
}

module.exports = { goalsFor, rackOf, unitOf, placeOfJet };
