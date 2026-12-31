'use strict';

// How the tugs and people get where they are to be, one at a time. Pure; the ways are foot-way.js's.
//   walkChange(deck, use, now)   { people | tools: { id: { way, since } } } the next one who sets out, or null
// - One with a goal goes there; where it is taken meanwhile, right beside it.
// - One who stands where a tow or a pilot comes by steps aside, and goes back after; so does one on an elevator that is to go down.
// - What people do while nobody needs them are jobs too (pastimes.js); a tug nobody needs is parked beside something, near where it was needed last (lee.js).

const G = require('../geometry.js');
const M = require('../movers.js');
const C = require('../crew-room.js');
const { needOf, awayFrom, standingOn } = require('../crew-near.js');
const { roadFor, isShut, isCaught, isCutOff } = require('../foot-way.js');
const { isPastime } = require('./pastimes.js');
const { besideLeaving, groundFor, parksFor, isParkedWell } = require('./lee.js');
const { stepOff } = require('./sweep.js');
const { boarded } = require('../lifts.js');

const THERE_M = 0.6, OFF_LIFT_M = 0.4, ASIDE_M = 1.2, PILOT_M = 6, BESIDE_M = 3, AT_TOW_M = 8, A_SECOND = 6, AGAIN_S = 3, TOUCH_M = 0.7;
const AT_PILOT = Object.freeze(['U', 'L', 'N', 'V', 'G', 'CRASH']);
const turn = (id, now, n) => (Math.floor(now / 1000) + [...id].reduce((s, c) => s + c.charCodeAt(0), 0)) % n === 0;

function walkChange(deck, use, now) {
  const { teams, crew } = deck, all = M.allOf(teams), comesBy = C.sweeper(deck, now), comesEver = C.sweeper(deck, now, null, Infinity), comesNow = C.sweeper(deck, now, null, undefined, true), standing = standingOn(deck);
  if (all.filter(([, m]) => m.way && m.since >= now).length >= A_SECOND) return null;
  const line = stepOff(deck, use, now);
  if (line) return line;
  const isNear = (p, need, unit, by = comesBy) => by(p, need + ASIDE_M) || standing.some(o => o.unit && o.unit !== unit && G.gap(o, p) < 20 && awayFrom(o, p) < PILOT_M), isGround = groundFor(deck, use, (p, need) => isNear(p, need, undefined, comesEver)), here = C.placesOf(deck, now), isLeaving = besideLeaving(deck), isTouched = (id, at) => Object.entries(here).some(([x, p]) => x !== id && G.gap(p, at) < TOUCH_M); // those of a tow go where the jet goes
  for (const [id, m] of all) {
    const group = crew.people[id] ? 'people' : 'tools', its = crew[group][id], job = crew.jobs[its.job], state = teams.jobs[m.side]?.state, isTug = m.role === 'TUG', isLoose = !job || isPastime(job);
    const lifts = boarded(deck, m.side).map(no => deck.plan.elevators[no].opening), isOnLift = (p) => lifts.some(o => G.isInside(o, p) || G.toEdge(o, p) < OFF_LIFT_M); // it goes down as soon as nobody is on it
    const his = AT_PILOT.includes(job?.kind) && its.goal ? deck.jets[job.about]?.unit ?? null : null, isSecuring = job?.at?.at(-1)?.flow === 'SAFE', isInWay = (p, need) => isOnLift(p) || isNear(p, need, his, isSecuring ? comesNow : isLoose ? comesEver : comesBy); /* a tow that is held waits for those who secure a jet: their tractor is what it waits for */ // one who has nothing to do there leaves the whole of its way at once
    // those who work at his jet stand by it
    if (state === 'TOWING' || (isTug && teams.jobs[m.side]?.isOnBar) || (m.role !== 'CART' && M.isTogether(teams.jobs[m.side]) && teams.jobs[m.side].cart)) continue;
    const mine = job?.kind === 'S' ? { ...use, launching: use.launching.filter(no => no !== job.about) } : job?.kind === 'R' ? { ...use, isLandingAreaReady: false } : isLoose ? { ...use, isLandingAreaReady: !use.isLandingAreaClosed } : use, except = m.role === 'CART' && job ? Object.values(job.posts) : [];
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
      const found = road(m, its.goal) ?? (job?.kind === 'S' || job?.kind === 'R' || isPastime(job) ? null : road(m, p => G.gap(p, its.goal) <= (job?.kind === 'T' && !isTug ? AT_TOW_M : BESIDE_M) && !isInWay(p, needOf(m)))), changed = set(found);
      if (changed) { const end = found.way.at(-1); changed[group][id].goal = { ...its.goal, f: end.f, r: end.r }; return changed; }
    }
    if (m.role === 'CART' || ['S', 'R', 'FOD'].includes(job?.kind) || (job?.kind === 'G' && its.goal && G.gap(at, its.goal) < THERE_M)) continue; // they stand where they have to
    if (isInWay(at, needOf(m)) || (isLoose && !isTug && (isTouched(id, at) || isLeaving(at))) || (isShut(deck, use, at) && (!its.goal || isLoose))) { const aside = road(m, p => !isInWay(p, needOf(m)) && !isShut(deck, use, p) && !(isLoose && isLeaving(p))); if (aside) return set(aside); continue; }
    if (!isTug || job || !turn(id, now, 6) || isParkedWell(deck, id, at, isGround)) continue;
    for (const to of parksFor(deck, id, at, isGround)) { const home = set(road(m, to)); if (home) return home; }
  }
  return null;
}

module.exports = { walkChange };
