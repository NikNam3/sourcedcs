'use strict';

// Tows on a flight deck: what may begin, what goes where, how long it takes (state page J, B, E). Pure but for what no-way.js remembers; a Deck is room.js's. The elevators are lifts.js's.
//   minutesFor(deck, moves)         until they are all done · isTowOver(deck, side, now)
//   inOrder(deck)                   [side] those that wait, the next one first
//   startDue(deck, use, now, { only, not })   among those sides: { side, to, way } the first in that order that may begin, or null · startOf(deck, side, use)   { to, way } for that one, or null
//   rerouteDue(deck, use, now)      { side, way } a tow under way that somebody now stands in the way of, and its way round him from where it is; null: none, or there is no way yet: it waits (rolling.js holds it)
//   blockersOf(deck, side, use)     null, or its tow was looked for with nobody moving and there is no way: those without whom there would be one, a jet or a catapult that launches, or those round it (no-way.js)
//                                   One that waits on an elevator to go below: who stays beside it
//   liftReached(deck, side, use)    { sides } the elevator it gets to once those on it are gone, or null: it is shut in
//   isCrossed(deck, no, now)        a tow is on that elevator, or still to roll over it
//   keepsLift(deck, no, now)        [{ side } or { unit }] who keeps it from moving, up or down
//   underWay(deck, side, now) · waitsAt(deck, way, fromM, type)   where it waits before an elevator that is not up · stopAt(deck, side, now)   where a tow that is stopped leaves the jet
//   use { isLandingAreaReady, isLandingAreaClosed, launching: [catapult numbers] }
// Numbers are ours.

const G = require('./geometry.js');
const R = require('./room.js');
const W = require('./way.js');
const L = require('./lifts.js');
const O = require('./lift-open.js');
const P = require('./opening.js');
const { TYPES, typeOf } = require('./types.js');
const { isTouching } = require('./way-room.js');
const { isInCatapultArea } = require('./catapult-area.js');
const { findOnce, whoIsIn } = require('./no-way.js');
const F = require('./respot/finder.js');
const M = require('./movers.js');
const { crewAt } = require('./tow-track.js');
const { beside, noseOf, awayFrom, hasTugRoom, SIDEWAYS, BAR_M, NEED_M } = require('./crew-near.js');

const STEP_M = 4;
const EFFORT = 400_000;      // places looked at for one way: some tenths of a second
const LOOK_M = 2;             // so often along its way a tow is looked at
const BEFORE_HOLE_M = 4;      // so far before any part of it comes over an elevator that is not up a tow waits: it rolls on for a second when it is told
const AHEAD_M = Object.freeze([0, 5]); // the tug at the end of the bar, and the director before it: they come to an elevator before the nose does
const STOPS_M = 4;            // and so far ahead one is counted on to roll before it stands
const A_RIDE = 2, RIDE_MIN = 2.5; // jets on an elevator, and how long until it can take the next: down, both rolled off, up
const ABOUT = Object.freeze({ longer: 1.1, moreM: 15, together: 6, teamMin: 1.8 }); // of a tow not planned yet; so many are under way at once, as a rule
const MINUTE_MS = 60_000, TUG_FROM_END_M = 10;

/** How far along its way, from `fromM` on, a tow waits before an elevator that is not up; Infinity: there is none on it. */
function waitsAt(deck, way, fromM, type) {
  if (Object.values(deck.lifts).every(l => l.state === 'AT_DECK')) return Infinity;
  const long = W.lengthOf(way), at = (m) => ({ ...W.along(way, Math.min(long, m)), type }), apart = P.isOverAny(deck, at(fromM)) ? 0 : undefined; // one that is parked beside it gets away from it
  const isTeamOver = (p) => Boolean(deck.teams) && Object.keys(deck.lifts).some(no => deck.lifts[no].state !== 'AT_DECK' && AHEAD_M.some(a => G.isInside(deck.plan.elevators[no].opening, beside(p, noseOf(p) + BAR_M + a, 0))));
  for (let m = fromM, was = true; m < long + LOOK_M; m += LOOK_M) {
    const p = at(m), is = P.isOverAny(deck, p, apart) || isTeamOver(p);
    if (is && !was) return Math.max(fromM, m - BEFORE_HOLE_M);
    was = is;
  }
  return Infinity;
}

/** How far a tow has come: DCS says it, else the time. */
function alongOf(deck, side, now) {
  const jet = deck.jets[side], way = W.wayOf(jet), timed = () => W.alongAfter(way, now - jet.since);
  return deck.towed[side]?.alongM ?? (P.isOverAny(deck, { ...jet.to, type: jet.type }) ? Math.min(timed(), waitsAt(deck, way, 0, jet.type)) : timed());
}
/** Where one that is towed is now, and how much of its way is behind it, 0 to 1. */
function underWay(deck, side, now) {
  const way = W.wayOf(deck.jets[side]), m = alongOf(deck, side, now), long = W.lengthOf(way);
  return { ...W.along(way, m), done: long > 0 ? Math.min(1, m / long) : 1 };
}
const isTowOver = (deck, side, now) => deck.towed[side]?.isThere ?? (now >= deck.jets[side].since + W.towedMs(W.wayOf(deck.jets[side])) && !P.isOverAny(deck, { ...deck.jets[side].to, type: deck.jets[side].type }));

/** Whether that tow is over the elevator's opening now, or comes over it in the next `aheadM` metres of its way. */
function comesOver(deck, no, side, now, aheadM, apart) {
  const jet = deck.jets[side], way = W.wayOf(jet), from = alongOf(deck, side, now), until = Math.min(W.lengthOf(way), from + aheadM);
  for (let m = from; m < until + LOOK_M; m += LOOK_M) if (P.isOver(deck, no, { ...W.along(way, Math.min(until, m)), type: jet.type }, apart)) return true;
  return false;
}
const towsOf = (deck) => Object.keys(deck.jets).filter(s => deck.jets[s].state === 'TOWED');
/** Whether a tow under way is on that elevator or has still to roll over it: lowered now it would hold it up. */
const isCrossed = (deck, no, now) => towsOf(deck).some(side => comesOver(deck, no, side, now, Infinity)) || crewOn(deck, no, now).length > 0;
/** Who walks or stands on it; those of a tow as long as it is up: it must not go with them on it. */
const crewOn = (deck, no, now) => {
  const { opening } = deck.plan.elevators[no], along = !deck.teams || deck.lifts[no].state !== 'AT_DECK' ? [] : towsOf(deck).filter(s => deck.teams.jobs[s]?.state === 'TOWING')
    .flatMap(s => Object.entries(crewAt(deck, s, deck.teams.jobs[s], alongOf(deck, s, now)))).filter(([, p]) => G.isInside(opening, p)).map(([id]) => id);
  return [...M.whoCrosses(deck, opening, now), ...along];
};
/** Who keeps an elevator from moving, up or down: those that stand over its opening and do not ride with it, and the tows that are over it or cannot stop before it.
 *  One that is held stands before it, perhaps for this very elevator: only what is truly over it counts, or each would wait for the other. One that only the clock moves is not held: its whole way counts while the elevator is up. */
function keepsLift(deck, no, now) {
  const isKeeping = (side) => {
    const its = deck.towed[side], jet = deck.jets[side];
    if (its?.isHeld ?? alongOf(deck, side, now) >= waitsAt(deck, W.wayOf(jet), 0, jet.type)) return comesOver(deck, no, side, now, 0, 0);
    return comesOver(deck, no, side, now, its || deck.lifts[no].state !== 'AT_DECK' ? STOPS_M : Infinity);
  };
  return [...L.besideOn(deck, no), ...towsOf(deck).filter(isKeeping).map(side => ({ side })), ...crewOn(deck, no, now).map(id => ({ side: id }))];
}

function minutesFor(deck, moves) {
  const tugs = Object.keys(deck.teams?.tugs ?? {}).length - M.SPARE_TUGS, busy = Array(deck.teams ? Math.max(1, tugs) : ABOUT.together).fill(0), below = moves.filter(m => m.to === null).length;
  for (const { side, to } of moves) {
    const jet = deck.jets[side], goal = to ?? L.placeOf(deck, deck.plan.elevators[1].places[0]);
    busy.sort((a, b) => a - b);
    busy[0] += W.towedMs([[jet.at, goal]]) * ABOUT.longer / MINUTE_MS + ABOUT.moreM / W.FAST_MS / 60 + (deck.teams ? ABOUT.teamMin : 0);
  }
  return Math.max(...busy, below ? Math.ceil(below / A_RIDE) * RIDE_MIN + busy.reduce((sum, m) => sum + m, 0) / busy.length : 0); // the elevator's rides come on top
}

/** Where a tow that is broken off leaves it: where DCS has it, for there it stands. Where only the time says how far it is, the next point of its way with room, or its end. */
function stopAt(deck, side, now) {
  const jet = deck.jets[side], way = W.wayOf(jet), long = W.lengthOf(way);
  if (deck.towed[side]) { const { f, r, h } = underWay(deck, side, now); return { f, r, h }; }
  for (let m = alongOf(deck, side, now); m < long; m += STEP_M) {
    const { f, r, h } = W.along(way, m);
    if (R.isRoom(deck, { f, r, h }, side) && !R.standingAt(deck, { f, r, h }, side).length) return { f, r, h };
  }
  return jet.to;
}

/** What does not step aside for a tow as people and free tugs do, each with an outline like a parked jet: the weapons carts nobody pushes now, and the tugs on the bar of another jet. */
function fixedAt({ teams }, side) {
  if (!teams) return [];
  const isOnBar = (t) => t.side !== null && t.side !== side && teams.jobs[t.side]?.isOnBar && teams.jobs[t.side].state !== 'TOWING', where = (c) => { const { f, r } = c.way ? c.way.at(-1) : c.at; return { f, r, h: 0 }; };
  const of = (all, type, is) => Object.entries(all).filter(([, c]) => is(c)).map(([id, c]) => ({ ...where(c), type, id }));
  return [...of(teams.carts, 'CART', c => c.side === null), ...of(teams.tugs, 'TUG', isOnBar)];
}

/** What no way may cross: what is in use, and an elevator that is not up. */
const ALL_LIFTS = Symbol('no elevator is in the way');
function shutFor(deck, use, type, to = null) {
  const away = to === ALL_LIFTS ? [] : L.shutLifts(deck, to), { halfWidthM } = TYPES[type];
  const isAcross = (p, no) => (p.h === undefined ? G.isInside(deck.plan.elevators[no].opening, p) || G.toEdge(deck.plan.elevators[no].opening, p) < halfWidthM : P.isOver(deck, no, { ...p, type }));
  return (p) => (use.isLandingAreaReady && G.isInLandingArea(deck.plan, p)) || use.launching.some(no => isInCatapultArea(deck.plan, p, no, type)) || away.some(no => isAcross(p, no));
}
/** Whether a way comes onto such ground; one that begins there may leave it. */
function isCrossing(legs, isShut) {
  const long = W.lengthOf(legs); let wasOpen = false;
  for (let m = 0; m < long + LOOK_M; m += LOOK_M) { const is = isShut(W.along(legs, Math.min(long, m))); if (is && wasOpen) return true; wasOpen ||= !is; }
  return false;
}

/** All a tow keeps clear of: what stands there or will, and those under way. One that is held somewhere stands there too: nobody knows how long. */
function othersOf(deck, side, now) {
  const all = Object.entries(deck.jets).filter(([s, j]) => s !== side && R.isCold(j));
  const under = all.filter(([, j]) => j.state === 'TOWED').map(([s, j]) => ({ s, j, legs: W.wayOf(j), alongM: alongOf(deck, s, now) })).map(t => ({ ...t, waitsAtM: waitsAt(deck, t.legs, t.alongM, t.j.type) }));
  const isHeld = ({ s, alongM, waitsAtM }) => deck.towed[s]?.isHeld ?? alongM >= waitsAtM;
  return {
    others: [...all.map(([s, j]) => ({ ...(j.state === 'TOWED' ? j.to : j.at), type: j.type, side: s, isLoose: R.isLoose(j) })),
      ...under.filter(isHeld).map(({ s, j }) => ({ ...underWay(deck, s, now), type: j.type, side: s })),
      ...deck.units.map(({ unit, f, r, h, type }) => ({ f, r, h: h ?? 0, type: typeOf(type), unit }))],
    towed: under.filter(t => !isHeld(t)).map(({ legs, alongM, waitsAtM }) => ({ legs, alongM, waitsAtM })),
  };
}

function liftReached(deck, side, use) {
  const { at } = deck.jets[side], goalOf = ({ places }) => L.placeOf(deck, places[0]);
  for (const lift of L.liftsToClear(deck, use).sort((a, b) => a.sides.length - b.sides.length || G.gap(at, goalOf(a)) - G.gap(at, goalOf(b)))) {
    const sides = lift.sides.filter(s => s !== side), jets = Object.fromEntries(Object.entries(deck.jets).filter(([s]) => !sides.includes(s)));
    if (sides.length < lift.sides.length) return { sides }; // it stands on it
    const { q, shut } = questionFor({ ...deck, jets }, side, use, 0);
    if (findOnce({ ...q, to: goalOf(lift), isQuick: sides.length > 0 }, shut)) return { sides };
  }
  return null;
}

/** Its place is the one the planner gave it (respot/settle.js); round all that stand there or will. Who rolls now is not looked at: deck traffic says who waits (traffic/ground.js). */
function wayFor(deck, side, from, to, use, now = null) {
  const held = now === null ? [] : towsOf(deck).filter(s => s !== side && deck.towed[s]?.isHeld).map(s => ({ ...underWay(deck, s, now), type: deck.jets[s].type, id: `${s} held` })); // one that waits stands there, for one that needs another way
  const { type } = deck.jets[side], others = [...held, ...fixedAt(deck, side), ...Object.entries(deck.jets).filter(([s, j]) => s !== side && R.isCold(j)).map(([s, j]) => ({ ...(j.state === 'TOWED' ? j.to : j.at), type: j.type, id: s })), ...deck.units.map(u => ({ f: u.f, r: u.r, h: u.h ?? 0, type: typeOf(u.type) ?? 'F14', id: String(u.unit) }))];
  const find = (isLiftShut) => {
    const isShut = shutFor(deck, use, type, isLiftShut ? to : ALL_LIFTS);
    return F.find({ plan: deck.plan, from, to: { f: to.f, r: to.r, h: to.h }, type, others, isShut, isTowable: legs => !isCrossing(legs, isShut), effort: { left: EFFORT } });
  };
  return find(true) ?? (L.shutLifts(deck, to).length ? find(false) : null); // over an elevator that is away only where there is no other way: it waits before it
}

/** Away from both ends of its way the tug needs room beside those that stand there. */
function withTug(deck, isShut, type, others, ends) {
  if (!deck.teams) return isShut;
  return (p) => isShut(p) || (p.h !== undefined && ends.every(e => !e || G.gap(e, p) > TUG_FROM_END_M) && !hasTugRoom(deck, { ...p, type }, others, SIDEWAYS));
}

function questionFor(deck, side, use, now, goal = deck.jets[side].to) {
  const { at, type, isBelow } = deck.jets[side], to = isBelow ? goal : null, met = othersOf(deck, side, now);
  return { q: { plan: deck.plan, from: at, type, ...met, isShut: withTug(deck, shutFor(deck, use, type, to), type, met.others, [at, goal]), waitsAt: legs => waitsAt(deck, legs, 0, type) }, shut: [use, L.shutLifts(deck, to), fixedAt(deck, side)] };
}

/** One that waits on an elevator to go below: those beside it that stay. Null: none. */
function besideOnLift(deck, side, at) {
  const no = Object.keys(deck.plan.elevators).find(n => !L.isKept(deck, n) && L.standsOn(deck, side, n));
  const by = no === undefined ? [] : L.besideOn(deck, no).filter(o => o.side !== side);
  return by.length ? by : null;
}

/** No elevator can be cleared: who stands over them, and those with the next player's spot. */
const whyNoLift = (deck) => Object.keys(deck.lifts).flatMap((no) => { const over = L.besideOn(deck, no); return over.length ? over : L.isKept(deck, no) ? [{ lift: no }] : []; });

function blockersOf(deck, side, use) {
  const { queue, isBelow, at } = deck.jets[side], isLowered = isBelow && queue !== null;
  if (isLowered && Object.keys(deck.plan.elevators).some(no => !L.isKept(deck, no) && L.standsOn(deck, side, no))) return besideOnLift(deck, side, at);
  const all = isLowered ? L.liftPlaces(deck, side, use) : [deck.jets[side].to], [to = null] = all;
  if (isLowered && to === null && !Object.values(deck.jets).some(j => j.state === 'TOWED')) return L.liftsToClear(deck, use)[0]?.sides.map(s => ({ side: s, unit: undefined })) ?? (O.carries(deck, use).length ? null : whyNoLift(deck)); // they stand on it
  if (queue === null || Object.values(deck.jets).some(j => j.state === 'TOWED')) return null;
  if (to === null) return []; // no place was found for it
  const there = R.standingAt(deck, to, side);
  if (there.length) return there.map(({ side: other, unit }) => ({ side: other, unit }));
  const by = all.map((goal) => {
    const { q, shut } = questionFor(deck, side, use, 0, goal), { type } = deck.jets[side];
    return whoIsIn({ ...q, to: goal }, shut, (some) => shutFor(deck, { ...use, launching: use.launching.filter(no => !some.includes(no)) }, type, isBelow ? goal : null), use.launching);
  });
  return by.includes(null) ? null : by.find(b => b.length) ?? []; // to every elevator it could go to
}

/** The ends of its way it may be parked at beside that one. */
const endsBeside = (jet, { isLoose }) => (isLoose ? [jet.at] : [jet.at, jet.to]);
/** Who stands on what is left of its way: the side of a cold jet, or null. Pilots' aircraft move by themselves: rolling.js waits for them. */
function standsInWay(deck, side, now) {
  const jet = deck.jets[side], way = W.wayOf(jet), long = W.lengthOf(way), from = alongOf(deck, side, now);
  const cold = Object.entries(deck.jets).filter(([s, j]) => s !== side && j.state === 'STANDING').map(([s, j]) => ({ ...j.at, type: j.type, side: s, isLoose: R.isLoose(j) }));
  for (let m = from; m < long; m += LOOK_M) {
    const p = { ...W.along(way, m), type: jet.type }, other = cold.find(o => isTouching(p, o, endsBeside(jet, o)));
    if (other) return other.side;
  }
  return null;
}

function rerouteDue(deck, use, now) {
  const all = Object.keys(deck.jets).filter(s => deck.jets[s].state === 'TOWED' && !isTowOver(deck, s, now) && (standsInWay(deck, s, now) !== null || deck.towed[s]?.isBlocked));
  if (!all.length) return null;
  const side = all[Math.floor(now / 1000) % all.length], { f, r, h } = underWay(deck, side, now), { to } = deck.jets[side]; // one a second: looking for a way takes time
  const way = wayFor(deck, side, { f, r, h }, to, use, now);
  return way ? { side, way } : null;
}

/** It stands where nobody is parked and waits to get away: its tow was broken off. */
const isStranded = (deck, side) => deck.jets[side].queue !== null && R.isLoose(deck.jets[side]);

/** Those that wait, as they are to be towed: one that is in everybody's way, what HANDLER ordered, then the planner's order. */
function inOrder(deck) {
  const rank = (s) => (isStranded(deck, s) ? 0 : deck.asked?.first?.includes(s) ? 1 : deck.jets[s].isByHand ? 2 : 3);
  return Object.keys(deck.jets).filter(s => deck.jets[s].state === 'STANDING' && deck.jets[s].queue !== null).sort((a, b) => rank(a) - rank(b) || deck.jets[a].queue - deck.jets[b].queue);
}

function startDue(deck, use, now, { only = null, not = [] } = {}) {
  for (const side of inOrder(deck).filter(s => !not.includes(s) && (only?.includes(s) ?? true))) {
    const found = startOf(deck, side, use, now);
    if (found) return { side, ...found };
  }
  return null;
}

/** Whether one that sets off out of its turn would stand in the way of one that comes before it: looked at as it will be when that one's turn comes, all before it where they go, all after it where they are. */
function shutsEarlier(deck, side, to, use) {
  const row = inOrder(deck), at = row.indexOf(side), { type } = deck.jets[side];
  if (at < 1) return false;
  return row.slice(0, at).some((other, n) => {
    const jet = deck.jets[other], [goal] = jet.isBelow ? Object.keys(deck.lifts).filter(no => !L.isKept(deck, no) && !P.standingOver(deck, no).some(o => o.unit !== undefined)).map(no => L.placeOf(deck, deck.plan.elevators[no].places[0])).sort((a, b) => G.gap(a, jet.at) - G.gap(b, jet.at)) : [jet.to];
    if (!goal || G.gap(goal, to) > FAR_BESIDE_M && G.gap(jet.at, to) > FAR_BESIDE_M && !isBetween(jet.at, goal, to)) return false;
    const before = row.slice(0, n), others = Object.entries(deck.jets).filter(([s, j]) => s !== other && s !== side && R.isCold(j) && !(before.includes(s) && j.isBelow) && !(jet.isBelow && L.standsOn(deck, s, liftAt(deck, goal)))).map(([s, j]) => ({ ...(before.includes(s) || j.state === 'TOWED' ? j.to : j.at), type: j.type, id: s }));
    const find = (more) => F.find({ plan: deck.plan, from: jet.at, to: { f: goal.f, r: goal.r, h: goal.h }, type: jet.type, others: [...others, ...more], isShut: () => false, effort: { left: EFFORT } });
    return find([{ ...to, type, id: side }]) === null && find([{ ...deck.jets[side].at, type, id: side }]) !== null; // where it stands now it is not in his way
  });
}
const FAR_BESIDE_M = 30;
const liftAt = (deck, p) => Object.keys(deck.plan.elevators).find(no => L.isNearLift(deck, p, no));
/** Near the straight line between them, or at the side of it a way may go. */
const isBetween = (a, b, p) => { const long = Math.max(1, G.gap(a, b)), x = ((p.f - a.f) * (b.f - a.f) + (p.r - a.r) * (b.r - a.r)) / long; return x > -FAR_BESIDE_M && x < long + FAR_BESIDE_M; };

/** { to, way } of a tow that may begin now, or null: its place is not free yet, or there is no way there. */
function startOf(deck, side, use) {
  const jet = deck.jets[side];
  for (const to of jet.isBelow ? L.liftPlaces(deck, side, use) : [jet.to].filter(Boolean)) {
    if (G.gap(jet.at, to) < 1) return { to, way: [[jet.at, to]] };
    if (R.standingAt(deck, to, side).length || (!jet.isBelow && (L.isGoingDown(deck, to, side) || O.shutsLast(deck, side, to, use)))) continue;
    const way = wayFor(deck, side, jet.at, to, use);
    if (way && (jet.isBelow || !shutsEarlier(deck, side, to, use))) return { to, way };
  }
  return null;
}

module.exports = { isCrossed, keepsLift, waitsAt, underWay, minutesFor, isTowOver, stopAt, standsInWay, endsBeside, rerouteDue, liftReached, inOrder, startDue, startOf, blockersOf };
