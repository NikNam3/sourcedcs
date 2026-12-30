'use strict';

// Who does the tows of a flight deck, and what is due of them (docs/adr/0237; CV NATOPS 7.4.3, 7.4.6). Pure; the parts are movers.js's, where they stand crew-room.js's, the fact deckTeams keeps them.
//   beginInput(deck, tugs)            ['begin', …] while her tugs and people are not there as the file has them, or null
//   teamInputs(deck, use, now)        [[kind, args]] what is due by itself: jobs that go on, teams that are free again, those that stand in the way or idle
//   towsDue(deck, use, now, think)    { jets: [[kind, args]], teams: [[kind, args]] } the next tow: a team is called to a jet that has a way, and it rolls once the team has it
//   followInput(deck, side, now)      ['follow', …] before that tow takes another way, or null: where its team is is known
//   isSecured(deck, sides)            nobody works at them any more: an elevator may take them
// Dynamic teams (human, 2026-12-30): each tow takes the tug and the people that are there first. One tug stays free. Each catapult that launches keeps its own six; one who is at a tow when it begins
// goes there after it. With all of them at the catapults no jet is towed.

const G = require('./geometry.js');
const M = require('./movers.js');
const { NEED_M, needOf, awayFrom, standingOn } = require('./crew-near.js');
const C = require('./crew-room.js');
const T = require('./tows.js');
const { serviceInputs } = require('./services.js');
const { guideInputs } = require('./directing.js');
const W = require('./way.js');
const { roadFor, isShut, isCaught } = require('./foot-way.js');

const IDLE_MS = 20_000, WAITS_MS = 90_000, HOME_M = 6, THERE_M = 1, MOST_TRIED = 3, ASIDE_M = 1.2, PILOT_M = 6, WORK_M = 60, BY_HAND_MS = 120_000;
const ROLES = Object.freeze(['DIRECTOR', 'DIRECTOR', 'HANDLER', 'HANDLER', 'HANDLER', 'HANDLER']); // of a catapult's six: two yellow, two white, two green shirts
const pointOf = ([f, r]) => ({ f, r });

function beginInput({ plan, teams }, tugs) {
  if (Object.keys(teams.tugs).length === tugs) return null;
  const mover = (role, home, cat) => ({ role, home, cat, at: home, way: null, since: null, side: null });
  return ['begin', {
    tugs: Object.fromEntries(plan.teams.tugs.slice(0, tugs).map((p, i) => [`T${i + 1}`, mover('TUG', pointOf(p), null)])),
    carts: Object.fromEntries(plan.teams.carts.map((p, i) => [`C${i + 1}`, mover('CART', pointOf(p), null)])),
    people: Object.fromEntries(Object.entries(plan.teams.people).flatMap(([no, all]) => all.map((p, i) => [`P${no}${i + 1}`, mover(ROLES[i], pointOf(p), no)]))),
  }];
}

const isFree = (m) => m.side === null;
const isCallable = (use) => (m) => isFree(m) && !use.launching.includes(m.cat);

/** Who can be called now; null: too few for a team. Asked before a way is looked for: that takes long. */
function freeFor({ teams }, use) {
  const tugs = Object.entries(teams.tugs).filter(([, m]) => isFree(m)), people = Object.entries(teams.people).filter(([, m]) => isCallable(use)(m)), of = (role) => people.filter(([, m]) => m.role === role);
  return tugs.length <= M.SPARE_TUGS || Object.entries(M.TEAM).some(([role, n]) => of(role).length < n) ? null : { tugs, of };
}

/** The team that is there first, or null: too few are free, or somebody does not get there. */
function teamFor(deck, side, use, now) {
  const jet = { ...deck.jets[side].at, type: deck.jets[side].type, side }, free = freeFor(deck, use);
  if (!free) return null;
  const { tugs, of } = free, near = (list) => [...list].sort((a, b) => G.gap(M.placeOf(a[1], now), jet) - G.gap(M.placeOf(b[1], now), jet));
  const people = [near(of('DIRECTOR'))[0], ...near(of('HANDLER')).slice(0, 2)].map(([id]) => id), posts = C.postsAt(deck, jet, { tug: 'T', people }, now), roads = {}, comesBy = C.sweeper(deck, now, null, Infinity);
  if (!posts.T || Object.entries(posts).some(([id, p]) => comesBy(p, id === 'T' ? NEED_M.tug : NEED_M.person))) return null; // once the tow is by
  const come = (list, goal) => {
    for (const [id, m] of near(list).filter(([id]) => !roads[id]).slice(0, MOST_TRIED)) {
      const teams = { ...deck.teams, tugs: { ...deck.teams.tugs }, people: { ...deck.teams.people } }; // those called just before are on their way
      for (const [x, road] of Object.entries(roads)) { const g = teams.tugs[x] ? 'tugs' : 'people'; teams[g][x] = { ...teams[g][x], ...road }; }
      const road = roadFor({ ...deck, teams }, m, goal, use, now);
      if (road) { roads[id] = { way: road.way, since: road.since }; return id; }
    }
    return null;
  };
  const director = come(of('DIRECTOR'), posts[people[0]]), left = director && come(of('HANDLER'), posts[people[1]]), right = left && come(of('HANDLER'), posts[people[2]]);
  const tug = right && come(tugs, posts.T); // last: it may shut the way to one side of the jet
  return tug ? { kind: 'TOW', side, tug, cart: null, people: [director, left, right], ways: roads } : null;
}

/** A jet that waits for a tow, or the one it had is over: nobody needs a team there. */
const isWanted = (jet) => jet?.state === 'STANDING' && jet.queue !== null;

const freed = (side) => ['release', { side, places: null, isDone: true }];
const isAtEnd = (deck, side, now) => T.isTowOver(deck, side, now) || (deck.towed[side]?.isStuck ?? false);
/** An ended tow is over for the deck once its team knows it. */
const isLetGo = ({ teams }, side) => teams?.jobs[side]?.state !== 'TOWING';

function jobInputs(deck, now) {
  const { teams, jets } = deck, all = { ...teams.tugs, ...teams.people }, there = Object.values(teams.jobs).some(j => j.state === 'TOWING') ? C.placesOf(deck, now) : null;
  return Object.entries(teams.jobs).filter(([, job]) => job.kind === 'TOW').flatMap(([side, job]) => {
    const jet = jets[side], on = (state, places = null) => [['next', { side, state, places }]];
    if (job.state === 'TOWING') return jet?.state === 'TOWED' && !isAtEnd(deck, side, now) ? [] : on('SECURING', Object.fromEntries([job.tug, ...job.people].map(id => [id, there[id]]))); // before the jet's way is forgotten
    if (job.state === 'SECURING') return now >= job.since + M.STEP_MS.SECURING || !jet?.at ? [freed(side)] : [];
    if (jet?.state === 'TOWED') return on(M.nextOf(job)); // it rolls: they have it
    if (!isWanted(jet)) return [freed(side)];
    if (job.state === 'CALLED') return [job.tug, ...job.people].some(id => M.isMoving(all[id], now)) ? [] : on('ATTACHING');
    return job.state !== 'READY' && now >= job.since + M.STEP_MS[job.state] ? on(M.nextOf(job)) : [];
  });
}

const TURNS = 6, turnOf = (id) => [...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % TURNS;
/** Whoever stands where a tow comes by, or a pilot taxis, steps aside; free ones go to the catapult that launches, or the foul line while the landing area is not CLOSED (before it is READY: nobody crosses it then), off an elevator, and to their shelter when nothing was to be done for a while. One goes with each call. */
function walkInputs(deck, use, now) {
  const { teams, plan, jets } = deck, openings = Object.values(plan.elevators).map(e => e.opening), standing = standingOn(deck), comesBy = C.sweeper(deck, now);
  const isTaken = (p) => Object.values(jets).some(j => j.at && ['STANDING', 'TOWED'].includes(j.state) && G.gap(j.to ?? j.at, p) < HOME_M + 5);
  const isInWay = (p, need) => comesBy(p, need + ASIDE_M) || standing.some(o => o.unit && G.gap(o, p) < 20 && awayFrom(o, p) < PILOT_M);
  const homes = Object.values(plan.teams.people).flat().map(pointOf), isClear = (p, need) => standing.every(o => awayFrom(o, p) >= need - 0.1) && !isInWay(p, need);
  for (const [id, m] of M.allOf(teams)) {
    const job = teams.jobs[m.side];
    if (m.role === 'CART' || (job && job.kind !== 'TOW' && job.state !== 'CALLED')) continue;
    if (M.isMoving(m, now) && job?.state !== 'TOWING' && isCaught(deck, m, now)) {
      const at = M.placeOf(m, now), again = roadFor(deck, m, m.way.at(-1), use, now);
      if (!again && job) return [freed(m.side)]; // the place is taken: they are called again
      const road = again ?? roadFor(deck, m, p => !isInWay(p, needOf(m)), use, now) ?? { way: [at, at], since: now };
      if (road.since > now || road.way.length > 2 || G.gap(road.way.at(-1), m.way.at(-1)) > 0.1) { if (!(road.way[0] === at && m.since === now)) return [['send', { id, way: road.way, since: road.since }]]; }
      continue;
    }
    if (M.isMoving(m, now) || (job && job.state !== 'READY')) continue;
    const at = M.placeOf(m, now), isTug = m.role === 'TUG', need = needOf(m), isAtCatapult = m.side === null && m.cat !== null && use.launching.includes(m.cat), post = m.side === null && !isAtCatapult && !use.isLandingAreaClosed ? plan.teams.landing[id] ?? null : null, isAtWork = isAtCatapult || post !== null;
    const isAside = isInWay(at, need) && !isAtCatapult, isOn = !isAtWork && ((!job && standing.some(o => awayFrom(o, at) < need - 0.2)) || openings.some(o => G.isInside(o, at)) || isShut(deck, use, at));
    const goal = post ? pointOf(post) : isAtWork ? pointOf(plan.teams.stations[m.cat][Number(id.at(-1)) - 1]) : isTug ? [m.home, ...[...plan.teams.tugs, ...plan.teams.aside].map(pointOf)].find(p => !isTaken(p) && !isInWay(p, need) && !(p !== m.home && Object.entries(teams.tugs).some(([x, o]) => x !== id && G.gap(o.way?.at(-1) ?? o.at, p) < HOME_M - 1))) : [m.home, ...homes].find(p => isClear(p, need) && !(p !== m.home && M.allOf(teams).some(([x, o]) => x !== id && G.gap(o.way?.at(-1) ?? o.at, p) < THERE_M)));
    const isIdle = m.side === null && now - (m.way ? M.arrivesAt(m) : m.since ?? -Infinity) >= IDLE_MS;
    if (job ? !isAside : !(isAside || isOn || isAtWork || (isIdle && Math.floor(now / 1000) % TURNS === turnOf(id)))) continue; // those who only go back do it a few at a time
    const isAway = goal && G.gap(goal, at) >= THERE_M, room = isAtWork ? { ...use, launching: use.launching.filter(no => no !== m.cat) } : use;
    const road = (!job && isAway && roadFor(deck, m, goal, room, now)) || ((isAside || isOn) && roadFor(deck, m, p => !isInWay(p, need) && !openings.some(o => G.isInside(o, p)), room, now)) || null;
    if (road) return [['send', { id, way: road.way, since: road.since }]];
  }
  return [];
}

const teamInputs = (deck, use, now, going, think) => { for (const its of [() => jobInputs(deck, now), () => guideInputs(deck, use, now, going, think), () => serviceInputs(deck, use, now, think), () => walkInputs(deck, use, now)]) { const due = its(); if (due.length) return due; } return []; };

/** Whether that tow would run onto somebody at work beside another jet: they are done in a moment. Those who wait step aside. */
function isOverWorkers(deck, { side, to, way }, now) {
  const { teams, jets } = deck, { at, type } = jets[side], legs = way ?? [[at, to]], long = Math.min(W.lengthOf(legs), WORK_M), at2 = C.placesOf(deck, now);
  const them = M.allOf(teams).filter(([, m]) => m.side !== side && ['CALLED', 'ATTACHING', 'UNCHAINING', 'SECURING', 'FUELLING', 'LOADING'].includes(teams.jobs[m.side]?.state)).map(([id, m]) => ({ p: M.isMoving(m, now) ? m.way.at(-1) : at2[id], need: needOf(m) }));
  for (let m = 0; them.length && m < long + 2; m += 2) { const o = { ...W.along(legs, Math.min(long, m)), type }; if (them.some(({ p, need }) => G.gap(o, p) < 20 && (awayFrom(o, p) < need || C.isAtTug(o, p, need)))) return true; }
  return false;
}

const lastDone = (teams) => Math.max(...M.allOf(teams).map(([, m]) => Math.max(M.arrivesAt(m), m.since ?? -Infinity)));
const none = Object.freeze({ jets: [], teams: [] });
function towsDue(deck, use, now, think) {
  const { teams, jets } = deck, had = Object.keys(teams.jobs), ready = had.filter(s => teams.jobs[s].kind === 'TOW' && teams.jobs[s].state === 'READY' && isWanted(jets[s]));
  const isQuiet = had.filter(s => teams.jobs[s].kind === 'TOW').length === ready.length && !Object.values(jets).some(j => j.state === 'TOWED');
  const only = isQuiet ? null : ready.length ? { only: ready } : null, found = only && think('start', { use, now, ...only });
  if (found) return isOverWorkers(deck, found, now) ? none : { jets: [['start', found]], teams: [] };
  const late = ready.find(s => now - teams.jobs[s].since >= WAITS_MS); // others may get away meanwhile
  if (late && !isQuiet) return { jets: [], teams: [freed(late)] };
  if (!isQuiet && !freeFor(deck, use)) return none;
  const next = think('start', { use, now, ...(isQuiet ? {} : { not: had }) });
  if (!next) return none;
  if (next.moves) return { jets: [['park', next]], teams: [] };
  const { side, to } = next;
  if (ready.includes(side) && isOverWorkers(deck, next, now)) return none;
  if (ready.includes(side) || (to && G.gap(jets[side].at, to) < 1)) return { jets: [['start', next]], teams: [] };
  if (jets[side].queue === null) return { jets: [['park', { moves: [{ side, to }] }]], teams: [] }; // one that is parked makes way (stuck.js)
  const asked = think('team', { side, use, now }), team = asked?.team ? M.fromNow(asked.team, now) : null;
  if (asked && !team && !had.length && isQuiet && now - lastDone(teams) >= BY_HAND_MS) return { jets: [['start', next]], teams: [] }; // no team gets to it: it is pushed by hand, or the deck would wait for ever
  return { jets: [], teams: team ? [['call', team]] : isQuiet && ready.length ? [freed(ready[0])] : [] };
}

function followInput(deck, side, now) {
  const job = deck.teams?.jobs[side];
  return job?.state === 'TOWING' && deck.teams.tugs[job.tug].since !== now ? ['follow', { side, places: Object.fromEntries(Object.entries(C.placesOf(deck, now)).filter(([id]) => [job.tug, ...job.people].includes(id))) }] : null;
}

const isSecured = ({ teams }, sides) => !teams || !sides.some(s => Object.hasOwn(teams.jobs, s));

module.exports = { beginInput, teamInputs, towsDue, followInput, isLetGo, isSecured, teamFor };
