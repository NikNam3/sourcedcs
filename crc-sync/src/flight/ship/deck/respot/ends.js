'use strict';

// Where every cold jet stands once the deck is set: worked out each time by the generator (fill.js) from who is there and what is in use. Pure, and slow (seconds): asked beside the server's work.
//   endOf(deck, setFor, { more, isSettled, tries, untilMs, clockMs })   [{ type, f, r, h, round, on, side }] the places, `side` of one that stays where it is
//     more      [type] those that come to those on deck · isSettled   nobody who stands where he may is asked to move
//     round     1: it gets out at once, 2: when those before it have left, …
//   groundNow(deck, setFor)   p { type, f, r, h } => whether one may stand there by itself, now
//   isMovable(jet)            it stands or is towed on deck and stays there
// Taken by others, so nobody is parked there: a pilot's aircraft and the rescue helicopter where they stand, a jet HANDLER put somewhere, and a place after landing for each pilot who will want one.

const G = require('../geometry.js'), { fill, groundOf } = require('./fill.js'), F = require('./finder.js'), { TYPES, typeOf } = require('../types.js'), { goalOf } = require('../room.js'), L = require('../lifts.js');

const TRIES = 24, FEW = 3, UNTIL_MS = 8000, BEST = 3, GEARS = 2, ROUND = 1.5, SHUT = 100, EFFORT = 400_000; // out in one go: pushed back once and off, or straight off (the human, 2026-12-31)
const LONG_M = 9.6, AROUND_M = 1, NEAR_M = 32;
const rad = (deg) => deg * Math.PI / 180;
const place = ([f, r, h]) => ({ f, r, h });

/** The ground one takes that stays there whatever is worked out here. */
function boxAt(p, half) {
  const c = Math.cos(rad(p.h ?? 0)), s = Math.sin(rad(p.h ?? 0)), a = LONG_M + AROUND_M, b = half + AROUND_M;
  return [[a, b], [a, -b], [-a, -b], [-a, b]].map(([x, y]) => [p.f + x * c - y * s, p.r + x * s + y * c]);
}
function takenBy({ plan, jets, units, landers = 0 }) {
  const byHand = Object.values(jets).filter(j => j.isByHand && !j.isBelow && goalOf(j)), free = plan.landing.map(place).filter(p => units.every(u => G.gap(u, p) > LONG_M));
  return [...byHand.map(j => boxAt(goalOf(j), TYPES[j.type].halfWidthM)),
    ...units.map((u) => { const t = TYPES[typeOf(u.type)] ?? TYPES.F14; return boxAt(u, t.category === 'Helicopters' ? t.halfSpreadM : t.halfWidthM); }),
    ...free.slice(0, landers).map(p => boxAt(p, TYPES.F14.halfWidthM))];
}
const isMovable = (j) => ['STANDING', 'TOWED'].includes(j.state) && !j.isBelow && !j.isByHand && j.mark !== 'DOWN' && TYPES[j.type].category !== 'Helicopters';

/** The elevators that carry nobody now: the next player's spot is on it, or a player or the helicopter is. */
const noLiftOf = (deck) => Object.keys(deck.plan.elevators).filter(no => L.isKept(deck, no) || L.besideOn(deck, no).some(o => o.unit !== undefined));

function groundNow(deck, setFor) {
  const { plan } = deck;
  return groundOf(plan, plan.areas[setFor], setFor === 'LAUNCH' ? () => false : p => G.isInLandingArea(plan, p), takenBy(deck));
}

/** Marks when each gets out. @returns those that never do */
function countRounds(plan, out, places) {
  const goals = [out, { ...out, h: out.h + 180 }], left = new Set(places), pos = ({ f, r, h }) => ({ f, r, h });
  const isOut = (p, others) => goals.some(to => { const legs = F.find({ plan, from: pos(p), to, type: p.type, others: others.map((q, i) => ({ id: String(i), type: q.type, ...pos(q) })), isShut: () => false, effort: { left: EFFORT } }); return legs !== null && legs.length <= GEARS; });
  const tried = new Map(); // -> who was left when it was last looked at: looked at again when one near it has gone, or when nobody else gets out
  for (let n = 1; left.size; n += 1) {
    const isNews = (p) => !tried.has(p) || tried.get(p).some(q => !left.has(q) && G.gap(p, q) < NEAR_M), look = (some) => some.filter((p) => { tried.set(p, [...left]); return isOut(p, [...left].filter(q => q !== p)); });
    const [news, rest] = [[...left].filter(isNews), [...left].filter(p => !isNews(p))], some = look(news), free = some.length ? some : look(rest);
    if (!free.length) break;
    for (const p of free) { p.round = n; left.delete(p); }
  }
  return [...left];
}

function endOf(deck, setFor, { more = [], isSettled = false, tries = isSettled ? FEW : TRIES, untilMs = UNTIL_MS, clockMs = () => performance.now(), rnd, noLift = noLiftOf(deck) } = {}) {
  const { plan } = deck, out = place(plan.out[setFor]), here = Object.entries(deck.jets).filter(([, j]) => isMovable(j)).map(([side, j]) => ({ side, type: j.type, ...goalOf(j) }));
  if (!here.length && !more.length) return [];
  const all = fill({ plan, areas: plan.areas[setFor], taken: takenBy(deck), isFoul: setFor === 'LAUNCH' ? () => false : p => G.isInLandingArea(plan, p), ...(here.length ? { start: here, more } : { wing: more }), isSettled, noLift, outF: out.f, keep: 2, tries, until: clockMs() + untilMs, ...(rnd ? { rnd } : {}) });
  const best = all.slice(0, isSettled ? 1 : BEST); // who gets out when takes the longest of it
  for (const one of best) {
    // who never gets out does not stand there: one at a time gives up its place, the one that frees most of the others
    for (let shut = countRounds(plan, out, one.places); shut.length; shut = countRounds(plan, out, one.places)) {
      const [{ p }] = shut.map(x => ({ p: x, n: countRounds(plan, out, shut.filter(q => q !== x)).length })).sort((a, b) => a.n - b.n);
      one.places.splice(one.places.indexOf(p), 1); one.cost += SHUT;
    }
    one.cost += one.places.reduce((sum, p) => sum + (p.round - 1) * ROUND, 0);
  }
  return best.sort((a, b) => a.cost - b.cost)[0].places;
}

module.exports = { endOf, groundNow, isMovable, noLiftOf };
