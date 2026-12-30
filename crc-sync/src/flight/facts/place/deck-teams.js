'use strict';

// deckTeams, a place fact of a ship: her tugs and deck crew and the tows they are at (docs/adr/0237; CV NATOPS 7.4.3). The parts are named in ship/deck/movers.js; what is due, and who
// is taken, is worked out in ship/deck/teams.js. Without `teams` in her file it stays empty.
// Kinds, the world alone: `begin { tugs, people }`, `call { kind, side, tug, cart, people, ways }` a team for a jet, `ways` { id: { way, since } }, `next { side, state, places }` its job goes on (`places` where its people and tug are then,
// or null: as they are), `follow { side, places }` where a tow's team is when
// it takes another way, `release { side, places, isDone }` they are free where they stand, `need { side, what }`, `forget { side }`, `push { side, way, since }` the cart goes with them, `guide { side, people, ways, way, untilM, isToCatapult }` directors for a pilot (ship/deck/directing.js), `hand { side }` the next of them has him, `send { id, way, since }` a free one, or one who waits with
// his jet, walks or drives somewhere, from then on.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const M = require('../../ship/deck/movers.js');

const WORLD = Object.freeze({ by: 'world' });
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isPoint = (p) => isPlain(p) && Object.keys(p).sort().join() === 'f,r' && Object.values(p).every(Number.isFinite);
const isRoad = (w) => Array.isArray(w) && w.length > 0 && w.every(isPoint);
const isGuide = (j) => isPlain(j.guide) && Object.keys(j.guide).sort().join() === 'isToCatapult,untilM,way' && typeof j.guide.isToCatapult === 'boolean' && Array.isArray(j.guide.way) && j.guide.way.length > 0
  && j.guide.way.every(p => isPlain(p) && [p.f, p.r, p.h].every(Number.isFinite)) && Array.isArray(j.guide.untilM) && j.guide.untilM.length === j.people.length && j.guide.untilM.every(Number.isFinite);
const badArgs = (detail) => refuse('BAD_ARGS', { detail });
const wrong = (detail) => refuse('BAD_TRANSITION', { detail });

const kind = (required, next) => (fact, args, ctx) => {
  const bad = checkArgs(args, { required });
  if (bad) return bad;
  const out = next(fact.values, args, ctx);
  return out.refusal ? out : { state: fact.state, values: { ...fact.values, ...out } };
};
const groupOf = (v, id) => (['tugs', 'carts', 'people'].find(g => Object.hasOwn(v[g], id)) ?? null);
/** The values with those movers changed: `changes` { id: what changes }. */
function moved(v, changes) {
  const out = { tugs: { ...v.tugs }, carts: { ...v.carts }, people: { ...v.people } };
  for (const [id, change] of Object.entries(changes)) { const g = groupOf(v, id); out[g][id] = { ...out[g][id], ...change }; }
  return out;
}
const allIn = (v) => ({ ...v.tugs, ...v.carts, ...v.people });
const { membersOf } = M;

const begin = kind(['tugs', 'carts', 'people'], (_, { tugs, carts, people }) => {
  const fresh = structuredClone({ tugs, carts, people, jobs: {}, needs: {} }), problem = checkDeckTeams(fresh);
  return problem ? badArgs(problem) : fresh;
});

const call = kind(['kind', 'side', 'tug', 'cart', 'people', 'ways'], (v, { kind: what, side, tug, cart, people, ways }, ctx) => {
  if (!Object.hasOwn(M.ORDERS, what) || what === 'GUIDE' || !Array.isArray(people) || !isPlain(ways) || (tug !== null) !== (what === 'TOW') || (cart !== null) !== (what === 'ARM')) return badArgs('a kind of job, who does it and their ways');
  const job = { kind: what, state: 'CALLED', since: ctx.now, tug, cart, people }, ids = membersOf(job), all = allIn(v), walking = ids.filter(id => id !== cart);
  if (Object.hasOwn(v.jobs, side)) return wrong(`${side} has a team`);
  if ((tug !== null && groupOf(v, tug) !== 'tugs') || (cart !== null && groupOf(v, cart) !== 'carts') || people.some(id => groupOf(v, id) !== 'people')
    || !walking.every(id => isPlain(ways[id]) && isRoad(ways[id].way) && Number.isFinite(ways[id].since))) return badArgs('a kind of job, who does it and their ways');
  if (ids.some(id => all[id].side !== null)) return wrong('one of them is at work');
  return { ...moved(v, Object.fromEntries(ids.map(id => [id, { ...(id === cart ? {} : { way: ways[id].way, since: ways[id].since }), side }]))), jobs: { ...v.jobs, [side]: job } };
});

/** Directors along a pilot's way, `untilM` metres of it the stretch of each. */
const guide = kind(['side', 'people', 'ways', 'way', 'untilM', 'isToCatapult'], (v, { side, people, ways, way, untilM, isToCatapult }, ctx) => {
  const job = { kind: 'GUIDE', state: 'CALLED', since: ctx.now, tug: null, cart: null, people, guide: { way, untilM, isToCatapult } }, isKnown = Array.isArray(people) && people.length > 0 && isPlain(ways) && people.every(id => groupOf(v, id) === 'people' && isPlain(ways[id]) && isRoad(ways[id].way) && Number.isFinite(ways[id].since));
  if (Object.hasOwn(v.jobs, side)) return wrong(`${side} has a team`);
  if (!isKnown || !isGuide(job)) return badArgs('directors, their ways, the way of the aircraft and the stretch of each');
  if (people.some(id => v.people[id].side !== null)) return wrong('one of them is at work');
  return { ...moved(v, Object.fromEntries(people.map(id => [id, { ...ways[id], side }]))), jobs: { ...v.jobs, [side]: job } };
});
/** The next one has him; the first is free. */
const hand = kind(['side'], (v, { side }, ctx) => {
  const job = v.jobs[side];
  if (job?.kind !== 'GUIDE' || job.people.length < 2) return wrong(`${side} has no next director`);
  const [id, ...people] = job.people;
  return { ...moved(v, { [id]: { at: M.placeOf(v.people[id], ctx.now), way: null, since: ctx.now, side: null } }), jobs: { ...v.jobs, [side]: { ...job, people, guide: { ...job.guide, untilM: job.guide.untilM.slice(1) } } } };
});

/** What a jet that landed has to get: fuel, then weapons. */
const need = kind(['side', 'what'], (v, { side, what }) => (Array.isArray(what) && what.every(w => ['FUEL', 'ARM'].includes(w)) ? { needs: { ...v.needs, [side]: what } } : badArgs('FUEL, ARM')));
/** It has flown again, or is below. */
const forget = kind(['side'], (v, { side }) => { const { [side]: _, ...needs } = v.needs; return { needs }; });

/** Its team brings the cart, or takes it back. */
const push = kind(['side', 'way', 'since'], (v, { side, way, since }, ctx) => {
  const job = v.jobs[side], state = job && M.nextOf(job);
  if (!['BRINGING', 'RETURNING'].includes(state)) return wrong(`${side} ${job?.state ?? 'has no team'}`);
  if (!isRoad(way) || !Number.isFinite(since)) return badArgs('a way and when');
  return { ...moved(v, { [job.cart]: { way, since } }), jobs: { ...v.jobs, [side]: { ...job, state, since: ctx.now } } };
});

const next = kind(['side', 'state', 'places'], (v, { side, state, places }, ctx) => {
  const job = v.jobs[side];
  if (!job || state === null || M.nextOf(job) !== state) return wrong(`${side} ${job?.state ?? 'has no team'}`);
  if (places !== null && !(isPlain(places) && membersOf(job).every(id => isPoint(places[id])))) return badArgs('a place for each of them');
  const all = allIn(v), still = Object.fromEntries(membersOf(job).map(id => [id, { at: places?.[id] ?? M.placeOf(all[id], ctx.now), way: null, since: null }]));
  return { ...moved(v, still), jobs: { ...v.jobs, [side]: { ...job, state, since: ctx.now } } };
});

/** They are there now: before their tow takes another way. */
const follow = kind(['side', 'places'], (v, { side, places }, ctx) => {
  const job = v.jobs[side];
  if (job?.state !== 'TOWING') return wrong(`${side} is not towed by a team`);
  return isPlain(places) && membersOf(job).every(id => isPoint(places[id])) ? moved(v, Object.fromEntries(membersOf(job).map(id => [id, { at: places[id], since: ctx.now }]))) : badArgs('a place for each of them');
});

const release = kind(['side', 'places', 'isDone'], (v, { side, places, isDone }, ctx) => {
  const job = v.jobs[side];
  if (!job) return wrong(`${side} has no team`);
  if (typeof isDone !== 'boolean' || (places !== null && !(isPlain(places) && membersOf(job).every(id => isPoint(places[id]))))) return badArgs('a place for each of them or null, and whether it is done');
  const all = allIn(v), { [side]: _, ...jobs } = v.jobs, left = (v.needs[side] ?? []).filter(w => !(isDone && w === job.kind));
  return { ...moved(v, Object.fromEntries(membersOf(job).map(id => [id, { at: places?.[id] ?? M.placeOf(all[id], ctx.now), way: null, since: ctx.now, side: null }]))), jobs, ...(v.needs[side] ? { needs: { ...v.needs, [side]: left } } : {}) };
});

const send = kind(['id', 'way', 'since'], (v, { id, way, since }) => {
  const g = groupOf(v, id);
  if (!g || !isRoad(way) || !Number.isFinite(since)) return badArgs('one of them, a way and when');
  const job = v.jobs[v[g][id].side];
  return !job || ['CALLED', 'READY'].includes(job.state) ? moved(v, { [id]: { way, since } }) : wrong(`${id} is at work`);
});

const MOVER_KEYS = 'at,cat,home,role,side,since,way', JOB_KEYS = 'cart,kind,people,since,state,tug', KEYS = ['carts', 'jobs', 'needs', 'people', 'tugs'];
const isMover = (m) => isPlain(m) && Object.keys(m).sort().join() === MOVER_KEYS && Object.hasOwn(M.FAST, m.role) && isPoint(m.home) && isPoint(m.at) && (m.way === null || (isRoad(m.way) && Number.isFinite(m.since)))
  && (m.since === null || Number.isFinite(m.since)) && (m.side === null || typeof m.side === 'string') && (m.cat === null || typeof m.cat === 'string');
function checkDeckTeams(v) {
  if (!isPlain(v) || Object.keys(v).sort().join() !== KEYS.join() || !KEYS.every(k => isPlain(v[k]))) return `carries exactly { ${KEYS.join(', ')} }`;
  const all = allIn(v), odd = Object.keys(all).find(id => !isMover(all[id]));
  if (odd) return `${odd} is no tug or person`;
  const job = Object.entries(v.jobs).find(([side, j]) => !isPlain(j) || Object.keys(j).filter(k => k !== 'guide').sort().join() !== JOB_KEYS || (j.kind === 'GUIDE') !== Object.hasOwn(j, 'guide') || (j.kind === 'GUIDE' && !isGuide(j)) || !M.ORDERS[j.kind]?.includes(j.state) || !Number.isFinite(j.since) || !Array.isArray(j.people) || membersOf(j).some(id => all[id]?.side !== side));
  if (job) return `the team of ${job[0]}`;
  const what = Object.entries(v.needs).find(([, w]) => !Array.isArray(w) || !w.every(x => ['FUEL', 'ARM'].includes(x)));
  return what ? `what ${what[0]} needs` : null;
}

module.exports = defineFact({
  name: 'deckTeams',
  placeKinds: ['ship'],
  isServerOnly: true,
  states: ['KNOWN'],
  initial: () => ({ state: 'KNOWN', values: { tugs: {}, carts: {}, people: {}, jobs: {}, needs: {} } }),
  transitions: { begin, call, guide, hand, need, forget, push, next, follow, release, send },
  writers: { begin: WORLD, call: WORLD, guide: WORLD, hand: WORLD, need: WORLD, forget: WORLD, push: WORLD, next: WORLD, follow: WORLD, release: WORLD, send: WORLD },
  cites: { begin: 'local', call: 'CV NATOPS 7.4.3', guide: 'CV NATOPS 7.4.4', hand: 'CV NATOPS 7.4.4', need: 'local', forget: 'local', push: 'local', next: 'CV NATOPS 7.4.3', follow: 'local', release: 'CV NATOPS 7.4.3', send: 'local' },
  persist: { version: 1, check: ({ values }) => { const problem = checkDeckTeams(values); return problem ? `deckTeams ${problem}` : null; } },
});
