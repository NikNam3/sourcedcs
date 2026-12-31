'use strict';

// Where the tugs and people of a flight deck are and will be, and where a team stands at its jet (docs/adr/0237). Pure; how near they may come is crew-near.js's.
//   towsAhead(deck, now, forMs)      [{ side, at }] where each tow is each second from now, held ones where they stand, `crew` its team
//   isAtTug(o, p, need)              p is too near to the tug and people of a tow that is there · sweeper(deck, now, but, ahead)   (p, need) => a tow comes by there on the next metres of its way; `isRollingOnly`: not one that is held
//   postsAt(deck, jet, job, now)     { id: { f, r } } the tug before the nose, its place kept free while it is not there yet (`job.tug` null), the director ahead of it where the driver sees him, a handler at each wing tip, or where there is room instead
//                                    `isReached(p)`: somebody gets there on foot
//   handlerPosts(jet, s)             the places beside its main wheels on one side, `s` 1 right, -1 left, clear of the wing, the best first
//   placesOf(deck, now)              { id: { f, r, h? } } where each is, those of a tow under way with it

const G = require('./geometry.js');
const M = require('./movers.js');
const T = require('./tows.js');
const W = require('./way.js');
const { TYPES } = require('./types.js');
const { NEED_M, BAR_M, HOOKED, noseOf, apart, awayFrom, standingOn, roomOnDeck, beside, onBar } = require('./crew-near.js');
const { crewAt } = require('./tow-track.js');
const P = require('./pilot-way.js');

const NEAR_M = 24, SWEPT_M = 40, SWEPT_STEP_M = 2, DODGE_M = 5, PUSH_M = 1.7;

const towedOn = (deck) => Object.keys(deck.jets).filter(s => deck.jets[s].state === 'TOWED');

function towsAhead(deck, now, forMs) {
  return towedOn(deck).map((side) => {
    const jet = deck.jets[side], way = W.wayOf(jet), long = W.lengthOf(way), here = T.underWay(deck, side, now), from = here.done * long, isHeld = deck.towed[side]?.isHeld ?? false;
    const job = deck.teams?.jobs[side], isWith = job?.state === 'TOWING', at = Array.from({ length: Math.ceil(forMs / 1000) + 1 }, (_, s) => {
      const m = isHeld ? from : Math.min(long, from + s * W.FAST_MS);
      return { ...W.along(way, m), type: jet.type, crew: isWith ? Object.entries(crewAt(deck, side, job, m)).map(([id, p]) => ({ ...p, isTug: id === job.tug })) : null };
    });
    return { side, at };
  });
}

/** The places of a tow on the next metres of its way. */
function sweptBy(deck, side, now, ahead) {
  const jet = deck.jets[side], way = W.wayOf(jet), long = W.lengthOf(way), from = T.underWay(deck, side, now).done * long, out = [];
  for (let m = from; m < Math.min(long, from + ahead) + SWEPT_STEP_M; m += SWEPT_STEP_M) out.push({ ...W.along(way, Math.min(long, m)), type: jet.type });
  return out;
}
function sweeper(deck, now, but = null, ahead = SWEPT_M, isRollingOnly = false) {
  const all = towedOn(deck).filter(s => s !== but && !(isRollingOnly && deck.towed[s]?.isHeld)).flatMap(side => sweptBy(deck, side, now, ahead)), led = P.aheadOf(deck).filter(p => p.side !== but).flatMap(p => p.at.filter(q => q.m <= ahead)); // a pilot who is led has no tug
  return (p, need) => led.some(o => G.gap(o, p) < NEAR_M && awayFrom(o, p) < need) || all.some(o => G.gap(o, p) < NEAR_M && (awayFrom(o, p) < need || isAtTug(o, p, need)));
}

/** Where the tug of a tow is, more or less. */
const isAtTug = (o, p, need) => (o.crew ? o.crew.some(c => (c.f - p.f) ** 2 + (c.r - p.r) ** 2 < (need + (c.isTug ? 1.7 : 0.5)) ** 2) : G.gap(beside(o, noseOf(o) + BAR_M, 0), p) < need + 1.7);
function handlerPosts(jet, s) {
  const { halfWidthM } = (TYPES[jet.type] ?? TYPES.FA18), out = halfWidthM + 1, nose = noseOf(jet);
  return [[0, out], [-3, out], [3, out], [4.5, 3.2], [7, 2.2], [nose + 1.2, 1.2], [-nose - 1.2, 1.5], [-nose - 1.2, 0.5], [0, out + 2], [-nose - 3, 2], [nose + 2, 3], [nose, 5]].map(([m, r]) => beside(jet, m, r * s));
}
const directorPosts = (jet) => [[4, 4], [4, -4], [6, 2.5], [6, -2.5], [7, 0], [2, 5], [2, -5], [9, 4], [9, -4], [0, 4], [0, -4]].map(([m, r]) => beside(jet, noseOf(jet) + BAR_M + m, r));

function postsAt(deck, jet, job, now, isReached = () => true) {
  const { plan } = deck, others = [...standingOn(deck).filter(o => o.side !== jet.side), ...towedOn(deck).filter(s => s !== jet.side).map(s => ({ ...T.underWay(deck, s, now), type: deck.jets[s].type }))].filter(o => G.gap(o, jet) < NEAR_M * 1.5);
  const comesBy = sweeper(deck, now, jet.side), here = placesOf(deck, now), own = [job.tug, ...job.people];
  const taken = M.allOf(deck.teams).filter(([id, m]) => !own.includes(id) && m.side !== null && m.side !== jet.side).map(([id, m]) => ({ p: M.isMoving(m, now) ? m.way.at(-1) : here[id], role: m.role })); // where those at other jets are, or will be
  const away = Object.keys(deck.lifts).filter(no => deck.lifts[no].state !== 'AT_DECK').map(no => plan.elevators[no].opening);
  const isOpen = (p, need) => G.isOnDeck(plan, p) && !away.some(o => G.isInside(o, p)) && (need > 1 || isReached(p)) && Math.min(G.toEdge(plan.hull, p), G.toEdge(plan.island, p)) >= (need < 1 ? 0.5 : need) && [...others, jet].every(o => awayFrom(o, p) >= need);
  const pick = (list, need, role) => {
    const free = list.filter(p => isOpen(p, need) && taken.every(t => G.gap(t.p, p) >= apart(t.role, role))), p = free.find(q => !comesBy(q, need)) ?? free[0] ?? null;
    if (p) taken.push({ p, role });
    return p;
  };
  const [director, left, right] = job.people, mostRoom = (list) => list.reduce((best, p) => { const m = Math.min(...[...others, jet].map(o => awayFrom(o, p))); return !best || m > best.m ? { p, m } : best; }, null).p;
  const comesEver = sweeper(deck, now, jet.side, Infinity), tugs = HOOKED.map(deg => onBar(jet, deg)).filter(p => !comesEver(p, NEED_M.tug)), tug = // deck traffic: a tow that is on its way there goes first, on the bar it would be in its way for long
    pick(tugs, NEED_M.tug, 'TUG') ?? pick(tugs, 1.2, 'TUG');
  return { ...(job.tug ? { [job.tug]: tug } : {}), [director]: pick(directorPosts(jet), NEED_M.person, 'DIRECTOR') ?? pick(handlerPosts(jet, 1).slice(3), NEED_M.person, 'DIRECTOR') ?? mostRoom(directorPosts(jet)),
    [left]: pick([...handlerPosts(jet, -1), ...handlerPosts(jet, 1)], NEED_M.person, 'HANDLER') ?? mostRoom(handlerPosts(jet, -1)), [right]: pick([...handlerPosts(jet, 1), ...handlerPosts(jet, -1)], NEED_M.person, 'HANDLER') ?? mostRoom(handlerPosts(jet, 1)) };
}

/** Those who push a cart walk behind it. */
function pushing(cart, people, now) {
  const at = M.placeOf(cart, now), way = cart.way ?? [cart.at], from = M.placeOf(cart, now - 900), to = G.gap(from, at) > 0.05 ? at : way[1] ?? at, back = G.gap(from, at) > 0.05 ? from : at, long = Math.max(0.01, G.gap(back, to)), f = (to.f - back.f) / long, r = (to.r - back.r) / long;
  return Object.fromEntries(people.map((id, i) => [id, { f: at.f - f * PUSH_M - r * (i - 0.5) * 0.9, r: at.r - r * PUSH_M + f * (i - 0.5) * 0.9 }]));
}

/** The nearest place clear of every aircraft: other tows come by while he goes along with his. */
function dodged(deck, p, near) {
  const isOpen = (q) => roomOnDeck(deck, q) >= 0 && near.every(o => awayFrom(o, q) >= NEED_M.person - 0.1);
  if (isOpen(p)) return p;
  for (let m = 0.4; m <= DODGE_M; m += 0.4) for (let deg = 0; deg < 360; deg += 20) { const q = { f: p.f + m * Math.cos(deg * Math.PI / 180), r: p.r + m * Math.sin(deg * Math.PI / 180) }; if (isOpen(q)) return q; }
  return p;
}

function placesOf(deck, now) {
  const { teams, jets } = deck, out = Object.fromEntries(M.allOf(teams).map(([id, m]) => [id, M.placeOf(m, now)]));
  for (const job of Object.values(teams.jobs)) if (job.cart !== null && M.isTogether(job)) Object.assign(out, pushing(teams.carts[job.cart], job.people, now));
  const towed = Object.entries(teams.jobs).filter(([side, job]) => job.state === 'TOWING' && jets[side]?.state === 'TOWED');
  if (!towed.length) return out;
  const all = [...standingOn(deck), ...towedOn(deck).map(s => ({ ...T.underWay(deck, s, now), type: jets[s].type, side: s }))];
  for (const [side, job] of towed) {
    const jet = all.find(o => o.side === side), near = all.filter(o => G.gap(o, jet) < NEAR_M * 1.5);
    for (const [id, p] of Object.entries(crewAt(deck, side, job, jet.done * W.lengthOf(W.wayOf(jets[side]))))) out[id] = id === job.tug ? p : dodged(deck, p, near);
  }
  return out;
}

module.exports = { towsAhead, isAtTug, sweeper, handlerPosts, postsAt, placesOf };
