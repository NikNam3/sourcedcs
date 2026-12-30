'use strict';

// deckTeams, a place fact of a ship: her tugs and deck crew and the tows they are at (docs/adr/0237; CV NATOPS 7.4.3). The parts are named in ship/deck/movers.js; what is due, and who
// is taken, is worked out in ship/deck/teams.js. Without `teams` in her file it stays empty.
// Kinds, the world alone: `begin { tugs, people }`, `call { side, tug, people, ways }` a team for a jet, `ways` { id: { way, since } }, `next { side, state, places }` its job goes on (`places` where its people and tug are then,
// or null: as they are), `follow { side, places }` where a tow's team is when
// it takes another way, `release { side }` they are free where they stand, `send { id, way, since }` a free one, or one who waits with
// his jet, walks or drives somewhere, from then on.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const M = require('../../ship/deck/movers.js');

const WORLD = Object.freeze({ by: 'world' });
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isPoint = (p) => isPlain(p) && Object.keys(p).sort().join() === 'f,r' && Object.values(p).every(Number.isFinite);
const isRoad = (w) => Array.isArray(w) && w.length > 0 && w.every(isPoint);
const badArgs = (detail) => refuse('BAD_ARGS', { detail });
const wrong = (detail) => refuse('BAD_TRANSITION', { detail });

const kind = (required, next) => (fact, args, ctx) => {
  const bad = checkArgs(args, { required });
  if (bad) return bad;
  const out = next(fact.values, args, ctx);
  return out.refusal ? out : { state: fact.state, values: { ...fact.values, ...out } };
};
const groupOf = (v, id) => (Object.hasOwn(v.tugs, id) ? 'tugs' : Object.hasOwn(v.people, id) ? 'people' : null);
/** The values with those movers changed: `changes` { id: what changes }. */
function moved(v, changes) {
  const out = { tugs: { ...v.tugs }, people: { ...v.people } };
  for (const [id, change] of Object.entries(changes)) { const g = groupOf(v, id); out[g][id] = { ...out[g][id], ...change }; }
  return out;
}
const membersOf = (job) => [job.tug, ...job.people];

const begin = kind(['tugs', 'people'], (_, { tugs, people }) => {
  const problem = checkDeckTeams({ tugs, people, jobs: {} });
  return problem ? badArgs(problem) : { tugs: structuredClone(tugs), people: structuredClone(people), jobs: {} };
});

const call = kind(['side', 'tug', 'people', 'ways'], (v, { side, tug, people, ways }, ctx) => {
  if (!Array.isArray(people) || !isPlain(ways)) return badArgs('a tug, people and their ways');
  const ids = [tug, ...people];
  if (Object.hasOwn(v.jobs, side)) return wrong(`${side} has a team`);
  if (groupOf(v, tug) !== 'tugs' || people.some(id => groupOf(v, id) !== 'people') || !ids.every(id => isPlain(ways[id]) && isRoad(ways[id].way) && Number.isFinite(ways[id].since))) return badArgs('a tug, people and their ways');
  if (ids.some(id => ({ ...v.tugs, ...v.people })[id].side !== null)) return wrong('one of them is at work');
  return { ...moved(v, Object.fromEntries(ids.map(id => [id, { way: ways[id].way, since: ways[id].since, side }]))), jobs: { ...v.jobs, [side]: { state: 'CALLED', since: ctx.now, tug, people } } };
});

const next = kind(['side', 'state', 'places'], (v, { side, state, places }, ctx) => {
  const job = v.jobs[side];
  if (!job || M.ORDER.indexOf(state) !== M.ORDER.indexOf(job.state) + 1) return wrong(`${side} ${job?.state ?? 'has no team'}`);
  if (places !== null && !(isPlain(places) && membersOf(job).every(id => isPoint(places[id])))) return badArgs('a place for each of them');
  const all = { ...v.tugs, ...v.people }, still = Object.fromEntries(membersOf(job).map(id => [id, { at: places?.[id] ?? M.placeOf(all[id], ctx.now), way: null, since: null }]));
  return { ...moved(v, still), jobs: { ...v.jobs, [side]: { ...job, state, since: ctx.now } } };
});

/** They are there now: before their tow takes another way. */
const follow = kind(['side', 'places'], (v, { side, places }, ctx) => {
  const job = v.jobs[side];
  if (job?.state !== 'TOWING') return wrong(`${side} is not towed by a team`);
  return isPlain(places) && membersOf(job).every(id => isPoint(places[id])) ? moved(v, Object.fromEntries(membersOf(job).map(id => [id, { at: places[id], since: ctx.now }]))) : badArgs('a place for each of them');
});

const release = kind(['side'], (v, { side }, ctx) => {
  const job = v.jobs[side];
  if (!job) return wrong(`${side} has no team`);
  const all = { ...v.tugs, ...v.people }, { [side]: _, ...jobs } = v.jobs;
  return { ...moved(v, Object.fromEntries(membersOf(job).map(id => [id, { at: M.placeOf(all[id], ctx.now), way: null, since: ctx.now, side: null }]))), jobs };
});

const send = kind(['id', 'way', 'since'], (v, { id, way, since }) => {
  const g = groupOf(v, id);
  if (!g || !isRoad(way) || !Number.isFinite(since)) return badArgs('one of them, a way and when');
  const job = v.jobs[v[g][id].side];
  return !job || ['CALLED', 'READY'].includes(job.state) ? moved(v, { [id]: { way, since } }) : wrong(`${id} is at work`);
});

const MOVER_KEYS = 'at,cat,home,role,side,since,way', JOB_KEYS = 'people,since,state,tug';
const isMover = (m) => isPlain(m) && Object.keys(m).sort().join() === MOVER_KEYS && Object.hasOwn(M.FAST, m.role) && isPoint(m.home) && isPoint(m.at) && (m.way === null || (isRoad(m.way) && Number.isFinite(m.since)))
  && (m.since === null || Number.isFinite(m.since)) && (m.side === null || typeof m.side === 'string') && (m.cat === null || typeof m.cat === 'string');
function checkDeckTeams(v) {
  if (!isPlain(v) || Object.keys(v).sort().join() !== 'jobs,people,tugs' || ![v.jobs, v.people, v.tugs].every(isPlain)) return 'carries exactly { tugs, people, jobs }';
  const all = { ...v.tugs, ...v.people }, odd = Object.keys(all).find(id => !isMover(all[id]));
  if (odd) return `${odd} is no tug or person`;
  const job = Object.entries(v.jobs).find(([side, j]) => !isPlain(j) || Object.keys(j).sort().join() !== JOB_KEYS || !M.ORDER.includes(j.state) || !Number.isFinite(j.since) || !Array.isArray(j.people) || membersOf(j).some(id => all[id]?.side !== side));
  return job ? `the team of ${job[0]}` : null;
}

module.exports = defineFact({
  name: 'deckTeams',
  placeKinds: ['ship'],
  states: ['KNOWN'],
  initial: () => ({ state: 'KNOWN', values: { tugs: {}, people: {}, jobs: {} } }),
  transitions: { begin, call, next, follow, release, send },
  writers: { begin: WORLD, call: WORLD, next: WORLD, follow: WORLD, release: WORLD, send: WORLD },
  cites: { begin: 'local', call: 'CV NATOPS 7.4.3', next: 'CV NATOPS 7.4.3', follow: 'local', release: 'CV NATOPS 7.4.3', send: 'local' },
  persist: { version: 1, check: ({ values }) => { const problem = checkDeckTeams(values); return problem ? `deckTeams ${problem}` : null; } },
});
