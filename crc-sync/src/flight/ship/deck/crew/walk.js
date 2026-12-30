'use strict';

// How the tugs and people get where they are to be, one at a time, and what those do who have nothing to do or stand in the way. Pure; the ways are foot-way.js's.
//   walkChange(deck, use, now, quietMs)   { people | tools: { id: { way, since } } } the next one who sets out, or null
// - One with a goal goes there; where it is taken meanwhile, right beside it.
// - One who stands where a tow or a pilot comes by steps aside, and goes back after.
// - One with nothing to do is where idle people are (idle.js): he shifts about, joins others, strolls off to look at something and comes back.

const G = require('../geometry.js');
const M = require('../movers.js');
const C = require('../crew-room.js');
const { needOf, awayFrom, standingOn, apart } = require('../crew-near.js');
const { roadFor, isShut, isCaught, isCutOff, isCorner } = require('../foot-way.js');
const { isInCatapultArea } = require('../catapult-area.js');
const I = require('./idle.js');
const { stepOff } = require('./sweep.js');

const THERE_M = 0.6, ASIDE_M = 1.2, PILOT_M = 6, BESIDE_M = 3, AT_TOW_M = 8, A_SECOND = 6, AGAIN_S = 3, GROUP_M = 14, OWN_M = 4, TOUCH_M = 0.7, SHIFT_M = 2, JOIN_M = 30, STROLL_M = 32, MATE_M = 2.2, BEHIND_MS = 2_000, ISLAND_M = 14, IDLE_APART_M = 1.4, FROM_JET_M = 3;
const AT_PILOT = Object.freeze(['U', 'L', 'N', 'V', 'G', 'CRASH']);
const turn = (id, now, n) => (Math.floor(now / 1000) + [...id].reduce((s, c) => s + c.charCodeAt(0), 0)) % n === 0;
const point = ([f, r]) => ({ f, r });

/** Whether one with nothing to do may stand there: where no aircraft goes, nobody works and no tow comes. */
function idleGround(deck, use, isInWay) {
  const { plan, jets } = deck, goals = Object.values(jets).filter(j => j.to && ['STANDING', 'TOWED'].includes(j.state)).map(j => ({ ...j.to, type: j.type })), standing = standingOn(deck), openings = Object.values(plan.elevators).map(e => e.opening);
  return (p) => !G.isInLandingArea(plan, p) && !G.isInside(plan.teams.yard, p) && !isShut(deck, use, p) && !Object.keys(plan.catapults).some(no => isInCatapultArea(plan, { h: 0, ...p }, no, 'FA18')) && !openings.some(o => G.isInside(o, p)) && !isCorner(plan, p) && [...standing, ...goals].every(o => G.gap(o, p) > 24 || awayFrom(o, p) >= FROM_JET_M / 2) && !isInWay(p, 0.6);
}

/** How somebody with nothing to do spends his time: { [id]: road } of him, and of who goes along with him; null: he stays as he is. */
function idleRoads(deck, id, m, isGround, quietMs, now, road) {
  const p = deck.crew.people[id], kind = I.placeOfIdle({ id, idleSince: p.idleSince }, now, quietMs), at = M.placeOf(m, now), { plan } = deck, isFine = isGround(at);
  const people = M.allOf(deck.teams).filter(([x, o]) => x !== id && o.role !== 'CART').map(([x, o]) => ({ id: x, o, isPerson: Boolean(deck.crew.people[x]), p: o.way ? o.way.at(-1) : o.at, m: Math.max(IDLE_APART_M, apart(o.role, m.role)) }));
  const others = people.filter(o => o.isPerson && G.gap(o.p, at) < 60), isGood = (q) => isGround(q) && people.every(o => G.gap(o.p, q) >= o.m), how = (q) => I.standAt(q, others), one = (r) => r && { [id]: r };
  const mood = isFine && !I.isCrowded(at, others) ? I.moodOf(id, now) : { what: 'HOME', n: id };
  if (!mood || (kind === 'STAY' && isFine && mood.what !== 'SHIFT')) return null; // the next job may be here
  const anchor = plan.teams.groups[I.groupOf(p)], isHome = (q) => (kind === 'GROUP' && anchor ? G.gap(point(anchor), q) <= GROUP_M : G.toEdge(plan.island, q) <= ISLAND_M);
  const near = (goal, m2) => (q) => G.gap(q, goal) <= m2 && isGood(q) && how(q) !== null, aim = (from, within) => I.ownPlace(mood.n, from, within);
  const shift = () => { const to = aim(at, SHIFT_M); return one(road(m, q => G.gap(q, to) < 1.5 && G.gap(q, at) > 0.5 && isGood(q))); };
  if (mood.what === 'SHIFT') return shift();
  if (mood.what === 'JOIN') return one(road(m, q => G.gap(q, at) > 3 && G.gap(q, at) < JOIN_M && isGood(q) && how(q) === 'JOIN')) ?? shift();
  if (mood.what === 'STROLL') {
    const own = road(m, near(aim(at, STROLL_M), OWN_M * 1.5));
    if (!own) return shift();
    const end = own.way.at(-1), mate = mood.isPair ? others.find(o => o.p === o.o.at && G.gap(o.p, at) <= MATE_M && deck.crew.people[o.id].job === null) : null, along = mate && road(mate.o, q => G.gap(q, end) > IDLE_APART_M && G.gap(q, end) < 3 && isGood(q));
    return { [id]: own, ...(along ? { [mate.id]: { ...along, since: Math.max(along.since, own.since + BEHIND_MS) } } : {}) };
  }
  const home = kind === 'GROUP' && anchor ? road(m, near(aim(point(anchor), GROUP_M), OWN_M)) : null;
  return one(home ?? road(m, q => isHome(q) && isGood(q) && how(q) !== null) ?? (isFine ? null : road(m, q => isHome(q) && isGood(q)) ?? road(m, isGood)));
}

function walkChange(deck, use, now, quietMs) {
  const { teams, crew } = deck, all = M.allOf(teams), comesBy = C.sweeper(deck, now), standing = standingOn(deck);
  if (all.filter(([, m]) => m.way && m.since >= now).length >= A_SECOND) return null;
  const line = stepOff(deck, use, now);
  if (line) return line;
  const isNear = (p, need, unit) => comesBy(p, need + ASIDE_M) || standing.some(o => o.unit && o.unit !== unit && G.gap(o, p) < 20 && awayFrom(o, p) < PILOT_M), isGround = idleGround(deck, use, isNear), here = C.placesOf(deck, now), isTouched = (id, at) => Object.entries(here).some(([x, p]) => x !== id && G.gap(p, at) < TOUCH_M); // those of a tow go where the jet goes
  for (const [id, m] of all) {
    const group = crew.people[id] ? 'people' : 'tools', its = crew[group][id], job = crew.jobs[its.job], state = teams.jobs[m.side]?.state, isTug = m.role === 'TUG';
    const his = AT_PILOT.includes(job?.kind) && its.goal ? deck.jets[job.about]?.unit ?? null : null, isInWay = (p, need) => isNear(p, need, his); // those who work at his jet stand by it
    if (state === 'TOWING' || (isTug && teams.jobs[m.side]?.isOnBar) || (m.role !== 'CART' && M.isTogether(teams.jobs[m.side]) && teams.jobs[m.side].cart)) continue;
    const mine = job?.kind === 'S' ? { ...use, launching: use.launching.filter(no => no !== job.about) } : job?.kind === 'R' ? { ...use, isLandingAreaReady: false } : use, except = m.role === 'CART' && job ? Object.values(job.posts) : [];
    const road = (who, goal) => roadFor(deck, who, goal, mine, now, { except }), set = (r) => (r ? { [group]: { [id]: { ...its, way: r.way, since: r.since } } } : null);
    if (M.isMoving(m, now)) {
      if (m.since >= now || !(isCutOff(deck, m, now) || (m.role !== 'CART' && isCaught(deck, m, now)))) continue;
      const at = M.placeOf(m, now), again = road(m, m.way.at(-1)) ?? road(m, p => !isInWay(p, needOf(m))) ?? { way: [at, at], since: now };
      if (again.way.length > 2 || G.gap(again.way.at(-1), m.way.at(-1)) > 0.1) return set(again);
      continue;
    }
    if (!turn(id, now, AGAIN_S) || m.since >= now) continue;
    const at = M.placeOf(m, now), isBusy = m.role === 'CART' && job && Object.values(job.posts).some(x => M.isMoving(teams.people[x], now) || G.gap(M.placeOf(teams.people[x], now), at) > 4);
    if (its.goal && !isBusy && G.gap(at, its.goal) >= THERE_M && !(job?.kind !== 'R' && isInWay(its.goal, needOf(m)) && isInWay(at, needOf(m)) === false && m.role !== 'CART')) {
      const found = road(m, its.goal) ?? (job?.kind === 'S' || job?.kind === 'R' ? null : road(m, p => G.gap(p, its.goal) <= (job?.kind === 'T' && !isTug ? AT_TOW_M : BESIDE_M) && !isInWay(p, needOf(m)))), changed = set(found);
      if (changed) { const end = found.way.at(-1); changed[group][id].goal = { f: end.f, r: end.r }; return changed; }
    }
    if (m.role === 'CART' || ['S', 'R', 'FOD'].includes(job?.kind) || (job?.kind === 'G' && its.goal && G.gap(at, its.goal) < THERE_M)) continue; // they stand where they have to
    if (isInWay(at, needOf(m)) || (!job && !isTug && isTouched(id, at)) || (isShut(deck, use, at) && !its.goal)) { const aside = road(m, p => !isInWay(p, needOf(m)) && !isShut(deck, use, p)); if (aside) return set(aside); continue; }
    if (job) continue;
    if (isTug) { const homes = [m.home, ...[...deck.plan.teams.tugs, ...deck.plan.teams.aside].map(point)], others = Object.entries(teams.tugs).filter(([x]) => x !== id).map(([, o]) => (o.way ? o.way.at(-1) : o.at));
      const goal = homes.find(p => others.every(o => G.gap(o, p) >= 4.2) && standing.every(o => awayFrom(o, p) >= needOf(m)) && !isInWay(p, needOf(m))); const home = goal && G.gap(goal, at) >= 1 && turn(id, now, 6) ? set(road(m, goal)) : null; if (home) return home; continue; }
    const idle = turn(id, now, 6) ? idleRoads(deck, id, m, isGround, quietMs, now, road) : null;
    if (idle) return { people: Object.fromEntries(Object.entries(idle).map(([x, r]) => [x, { ...crew.people[x], way: r.way, since: r.since }])) };
  }
  return null;
}

module.exports = { walkChange };
