'use strict';

// Where each one goes for a step of a job (flows.json's `where`), on the deck as it is. Pure. A place is a point; whether one gets there is walk.js's.
//   goalsFor(deck, use, now, id, job)   { member: { f, r } or null } for the step it is at, those who go ahead for the next one with them; null: there is no room for him now
//   unitOf(deck, side) · placeOfJet(deck, side)   { f, r, h, type, side }, a pilot's where he is

const G = require('../geometry.js');
const M = require('../movers.js');
const C = require('../crew-room.js');
const { needOf, awayFrom, standingOn, roomOnDeck, beside, apart, noseOf, NEED_M } = require('../crew-near.js');
const { at, eachNear, joined, openFor } = require('../foot-grid.js');
const { TYPES, typeOf } = require('../types.js');
const { stepOf, directorsOf } = require('./state.js');
const { lineAhead } = require('./sweep.js');
const { whoOf } = require('./kinds.js');

const NEAR_M = 24, FAR_M = 45, ALONG_M = Object.freeze([4, 6, 2, 0, 8, 10, -3, -8]), OUT_M = Object.freeze([0, 1.5, 3]);
const FUEL_AT = Object.freeze([{ role: 'HANDLER', m: 0, r: 0 }, { role: 'HANDLER', m: -1.6, r: 0.3 }]), CART_AT = Object.freeze([{ role: 'CART', m: 0, r: 0 }]);
const ROUND_TUG = Object.freeze([[0, -2.8], [-2.6, -2.4], [2.6, -2.4], [0, 2.8], [-3.4, 0], [3.4, 0], [-2.6, 2.4], [2.6, 2.4]]), ROUND_CART = Object.freeze([[-1.9, 0.6], [-1.9, -0.6], [1.9, 0.6], [1.9, -0.6], [0.6, -1.9], [-0.6, -1.9]]);
const LANDING = Object.freeze({ watch: 'P41', hook1: 'P45', hook2: 'P46', lso1: 'P43', lso2: 'P44' });
const RACK = Object.freeze([0, 5, -5, 10, -10]);

const point = ([f, r]) => ({ f, r });
const unitOf = (deck, side) => deck.units.find(u => u.unit === deck.jets[side]?.unit) ?? null;
function placeOfJet(deck, side) {
  const jet = deck.jets[side], u = jet?.state === 'OUT' ? unitOf(deck, side) : null;
  return u ? { f: u.f, r: u.r, h: u.h ?? 0, type: typeOf(u.type) ?? 'F14', unit: u.unit, side } : jet?.at ? { ...jet.at, type: jet.type, side } : null;
}

/** p => one gets there from `from`, the island as nothing is said: no place shut in between parked jets. */
function reachedOn(deck, need = NEED_M.person, from = point(deck.plan.teams.rack)) {
  const blocked = openFor(deck, need, need === NEED_M.person ? 0.5 : need); let start = null;
  eachNear(from, 6, (i) => { if (!blocked[i] && (start === null || G.gap(at(i), from) < G.gap(at(start), from))) start = i; });
  if (start === null) return () => true;
  const seen = joined(blocked, start);
  return (p) => { let is = false; eachNear(p, 0.9, (i) => { is ||= seen[i] === 2; }); return is; };
}

/** The nearest place to the jet one of that size gets to: what he brings is carried from there, where others stand all round it. */
function nearestTo(jet, isReached, isOpen, role) {
  const cells = [];
  eachNear(jet, FAR_M, (i) => { const p = at(i), m = G.gap(p, jet); if (m <= FAR_M) cells.push({ p, m }); });
  return cells.sort((a, b) => a.m - b.m).find(({ p }) => isReached(p) && isOpen(p, role))?.p ?? null;
}

/** p, role => nobody at work, no aircraft and no tow is there. */
function openAt(deck, now, own) {
  const standing = standingOn(deck), comesBy = C.sweeper(deck, now), here = C.placesOf(deck, now), { people, tools } = deck.crew;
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
const atJet = (deck, job, jet, tug, now) => C.postsAt(deck, jet, { tug, people: [job.posts.director, job.posts.bar, job.posts.chocks] }, now, reachedOn(deck));
/** Only one goes to the tractor and with it; the others walk to the jet meanwhile, not to where the tractor stood. */
function ahead(deck, job, jet, tug, now) {
  if (!jet || !job.posts.director) return {};
  const all = atJet(deck, job, jet, tug, now);
  return Object.fromEntries([job.posts.director, job.posts.chocks].map(id => [id, all[id]]));
}

const AT = Object.freeze({
  T: ({ deck, now, job, ids, tug, jet, isOpen, step }) => {
    if (step === 'beside') return { ...ahead(deck, job, jet, tug, now), ...shared(ids, ROUND_TUG.map(([f, r]) => ({ f: M.placeOf(deck.teams.tugs[tug], now).f + f, r: M.placeOf(deck.teams.tugs[tug], now).r + r })), isOpen) };
    return jet ? atJet(deck, job, jet, tug, now) : none(ids); // all go at once, as they do: the tug is not waited for to set out
  },
  BAR: ({ deck, ids, isOpen, job, jet, tug, now }) => ({ ...ahead(deck, job, jet, tug, now), ...shared(ids, RACK.map(m => ({ f: deck.plan.teams.rack[0] + m, r: deck.plan.teams.rack[1] })), isOpen, 'TUG') }),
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
  N: ({ ids, jet, isOpen, job }) => (jet ? shared([job.posts.captain, job.posts.chocks], [[6, 4], [6, -4], [8, 3], [8, -3], [4, 6], [4, -6], [11, 3], [11, -3], [14, 0], [2, 8], [2, -8]].map(([m, r]) => beside(jet, noseOf(jet) + m, r)), isOpen) : none(ids)),
  V: ({ ids, jet, isOpen, job }) => { const to = job.guide?.to ?? jet; return to ? shared(ids, [[6, 4], [6, -4], [8, 3], [8, -3], [4, 6], [4, -6], [11, 3], [11, -3]].map(([m, r]) => beside(to, noseOf(to) + m, r)), isOpen) : none(ids); },
  S: ({ deck, job }) => Object.fromEntries(['shooter', 'director', 'white1', 'white2', 'green1', 'green2'].map((p, i) => [job.posts[p], point(deck.plan.teams.stations[job.about][i])])),
  R: ({ deck, job, ids, step, jet, isOpen }) => (step === 'toHook' ? shared(ids, [[-noseOf(jet ?? {}) - 4, 3], [-noseOf(jet ?? {}) - 4, -3], [-noseOf(jet ?? {}) - 6, 0]].map(([m, r]) => jet && beside(jet, m, r)).filter(Boolean), isOpen)
    : Object.fromEntries(Object.entries(job.posts).map(([p, id]) => [id, point(deck.plan.teams.landing[LANDING[p]])]))),
  HOT: ({ deck, now, tug, ids, step, isOpen }) => { const t = deck.crew.tools[tug]; return step === 'place' ? { [tug]: t.home } : shared(ids, ROUND_TUG.map(([f, r]) => ({ f: M.placeOf(t, now).f + f, r: M.placeOf(t, now).r + r })), isOpen); },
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
  const own = [...Object.values(job.posts), ...Object.values(job.tools)], isJet = !['S', 'R', 'HOT', 'FOD', 'ELEV'].includes(job.kind), jet = isJet ? placeOfJet(deck, job.about) : null;
  return AT[flow]({ deck, use, now, id, job, ids, tug, jet, step: f?.step ?? null, isOpen: openAt(deck, now, own) });
}

module.exports = { goalsFor, unitOf, placeOfJet };
