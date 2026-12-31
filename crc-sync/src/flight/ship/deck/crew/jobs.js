'use strict';

// The jobs of a flight deck, one second after the other: needs become jobs, jobs get their people from the deck chief (schedule.js) and walk their flow (flow-run.js), and are over or broken off (state page Q). Pure.
//   tick(crew, board, now)    { crew, orders: [{ job, ids, act, … }], said: [{ what, job, … }] }
//   Crew    { jobs: { id: Job }, tries: { need: { openedAt, n, notBefore, isForHandler } }, people: { id: { jacket, cat, job, post, idleSince } }, tools: { id: { what, job } } }     plain data, it is stored
//   Job     { kind, about, state, since, posts: { post: person }, tools: { what: tool }, at, isEnding }     its id is its need's
//             state GATHERING, a tow until its tractor is there too · WORKING. DONE and BROKEN OFF are not kept: who was in it is free
//   board   needs() [{ id, kind, about, dueAt, notBefore, frees, isFirst }] what is to be done now, `notBefore` Infinity while it cannot be · isGone(job) whom or what it is for is no more · areThere(job) all are where the job begins · isBarInHand(job) its people have a tow bar, which goes back into a rack before they are free ·
//           eta(personId, need, post) · look(look, job, frame) · isDone(step, job, frame) · standsMs(job)
// Whatever goes wrong inside a job ends that job alone: it is said, its people are free, and the need is tried again later (again and again, later each time).

const { FLOWS, ACTIONS } = require('./flows.js');
const { KINDS, whoOf } = require('./kinds.js');
const { begin, advance } = require('./flow-run.js');
const { schedule, againAfter } = require('./schedule.js');
const { left } = require('./leaving.js');

const GATHER_MS = 4 * 60_000, SAFE_MS = 4 * 60_000, OVERDUE_MS = 10_000, STEP_MS = 3 * 60_000, PULL_MS = 8 * 60_000, CART_MS = 5 * 60_000; // no single thing one of ours does takes longer: he is stuck; a tow is broken off by itself where it stands too long

const isIdle = (job) => KINDS[job.kind].lane === 'IDLE'; // nobody misses it
const membersOf = (job) => Object.values(job.posts);
const idsFor = whoOf;

function freed(crew, id, now) {
  const { [id]: _, ...jobs } = crew.jobs, mine = (m) => m.job === id;
  return { ...crew, jobs,
    people: Object.fromEntries(Object.entries(crew.people).map(([k, m]) => [k, mine(m) ? { ...m, job: null, post: null, idleSince: now } : m])),
    tools: Object.fromEntries(Object.entries(crew.tools).map(([k, t]) => [k, mine(t) ? { ...t, job: null } : t])) };
}
function brokenOff(crew, id, now, why) {
  if (isIdle(crew.jobs[id])) return { crew: freed(crew, id, now), said: [] };
  const tried = crew.tries[id] ?? { openedAt: now, n: 0 }, n = tried.n + 1, again = againAfter(n, now);
  return { crew: { ...freed(crew, id, now), tries: { ...crew.tries, [id]: { ...tried, n, ...again } } }, said: [{ what: 'BROKEN_OFF', job: id, why, isForHandler: again.isForHandler }] };
}
const over = (crew, id, now) => { const { [id]: _, ...tries } = crew.tries; return { crew: { ...freed(crew, id, now), tries }, said: [{ what: 'DONE', job: id }] }; };
const isBarInHand = (job, board) => board.isBarInHand?.(job) ?? false;
const safeOf = (job, board) => (KINDS[job.kind].safe === 'AWAY' && !isBarInHand(job, board) ? null : KINDS[job.kind].safe);
/** Broken off at work: what hangs on the jet comes off first. */
function endOf(crew, id, board, now, why) {
  const job = crew.jobs[id], safe = safeOf(job, board);
  if (job.state !== 'WORKING' || job.isEnding || !safe) return brokenOff(crew, id, now, why);
  return { crew: { ...crew, jobs: { ...crew.jobs, [id]: { ...job, since: now, isEnding: why, at: begin(FLOWS, safe, now) } } }, said: [] };
}

/** One of ours has not done what he was sent to do; a step with a limit of its own says itself what comes then. */
function isStuck(job, now) {
  const f = job.at.at(-1), s = FLOWS[f.flow].steps[f.step];
  return f.isBegun && ACTIONS.includes(s.act) && !s.late && now - f.since >= (s.where === 'new place of the jet' ? PULL_MS : s.who === 'cart' ? CART_MS : STEP_MS);
}

/** It waits for its vehicle. */
const isShort = (job) => KINDS[job.kind].tools.some(what => !job.tools[what]);

function whyEnd(job, isWanted, board, now) {
  const k = KINDS[job.kind], ms = now - job.since;
  if (job.isEnding) return ms >= SAFE_MS ? job.isEnding : null;
  if (board.isGone(job)) return 'GONE';
  if (job.state === 'GATHERING') return !isWanted ? 'NOT_WANTED' : ms >= GATHER_MS && !isShort(job) ? 'NOT_THERE' : null;
  if (isStuck(job, now)) return 'STUCK';
  return k.mostMs !== null && ms >= k.mostMs ? 'TOO_LONG' : null;
}

function step(crew, id, isWanted, board, now) {
  const job = crew.jobs[id], why = whyEnd(job, isWanted, board, now);
  if (why) return { orders: [], ...endOf(crew, id, board, now, why) };
  if (job.state === 'GATHERING') return board.areThere(job) ? step({ ...crew, jobs: { ...crew.jobs, [id]: { ...job, state: 'WORKING', since: now, at: begin(FLOWS, job.kind, now) } } }, id, isWanted, board, now) : { crew, orders: [], said: [] };
  const mine = { look: (l, f) => board.look(l, job, f), isDone: (s, f) => board.isDone(s, job, f), standsMs: () => board.standsMs(job) }, went = advance(FLOWS, job.at, mine, now);
  const orders = went.orders.map(o => ({ job: id, ids: idsFor(job, o.who), ...o }));
  if (went.isOver) return { orders, ...(job.isEnding ? brokenOff(crew, id, now, job.isEnding) : over(crew, id, now)) };
  return { crew: { ...crew, jobs: { ...crew.jobs, [id]: { ...job, at: went.at } } }, orders, said: [] };
}

/** One that fails for a reason nobody thought of is over; the others never notice. */
function safely(crew, id, isWanted, board, now) {
  try { return step(crew, id, isWanted, board, now); } catch (e) { const { crew: next, said } = brokenOff(crew, id, now, 'ERROR'); return { crew: next, orders: [], said: said.map(s => ({ ...s, error: String(e?.message ?? e), at: crew.jobs[id].at?.at(-1)?.step ?? null })) }; }
}

/** When whoever is in that job is free again, about. */
function freeAt(job, now) {
  const k = KINDS[job.kind];
  return k.isFixed || k.isStandby ? Infinity : Math.max(now + OVERDUE_MS, job.since + k.workMs);
}

function chosen(crew, needs, board, now) {
  const busy = (m) => (m.job === null || isIdle(crew.jobs[m.job]) ? { until: null, isStandby: false, lane: null } : { until: freeAt(crew.jobs[m.job], now), isStandby: KINDS[crew.jobs[m.job].kind].isStandby === true && !isBarInHand(crew.jobs[m.job], board), lane: KINDS[crew.jobs[m.job].kind].lane });
  const open = needs.filter(n => !crew.jobs[n.id]).map(n => ({ frees: [], isFirst: false, dueAt: null, ...n, openedAt: crew.tries[n.id].openedAt, notBefore: Math.max(n.notBefore ?? 0, n.isFirst ? 0 : crew.tries[n.id].notBefore) }));
  const isOwn = (id, need) => !KINDS[need.kind].isOwnCrew || !crew.people[id] || crew.people[id].cat === need.about;
  const eta = (m, need, post, has) => (isOwn(m.id, need) ? board.eta(m.id, need, post, has) : Infinity);
  const waiting = Object.entries(crew.jobs).filter(([, job]) => KINDS[job.kind].later && !job.isEnding && isShort(job)).map(([id, job]) => ({ ...needs.find(n => n.id === id), id, kind: job.kind, about: job.about, openedAt: job.since }));
  return schedule({ needs: open, waiting, people: Object.entries(crew.people).map(([id, m]) => ({ id, jacket: m.jacket, ...busy(m) })), tools: Object.entries(crew.tools).map(([id, t]) => ({ id, what: t.what, ...busy(t) })) }, eta, now);
}

/** Standby that is needed elsewhere. */
function brokenFor(crew, from, now) {
  let next = crew, said = [];
  for (const id of from) { const out = brokenOff(next, id, now, 'NEEDED_ELSEWHERE'); next = { ...out.crew, tries: { ...out.crew.tries, [id]: { ...out.crew.tries[id], n: 0, isForHandler: false } } }; said = [...said, ...out.said]; }
  return { crew: next, said };
}
/** The vehicle a team waits for: from now on it is to be there. */
function given(before, { need, tools }, now) {
  const { crew, said } = brokenFor(before, new Set(Object.values(tools).map(id => before.tools[id].job).filter(Boolean)), now), job = crew.jobs[need];
  return { crew: { ...crew, tools: { ...crew.tools, ...Object.fromEntries(Object.values(tools).map(id => [id, { ...crew.tools[id], job: need }])) }, jobs: { ...crew.jobs, [need]: { ...job, since: now, tools: { ...job.tools, ...tools } } } }, orders: [{ job: need, ids: Object.values(tools), act: 'gather' }], said };
}

function called(before, { need, posts, tools }, all, now) {
  const { kind, about } = all.find(n => n.id === need);
  const crew = Object.values(posts).filter(id => before.people[id].job && isIdle(before.jobs[before.people[id].job])).reduce((c, id) => left(c, id, now), before); // what he did to pass the time is over
  const from = new Set([...Object.values(posts).map(id => crew.people[id].job), ...Object.values(tools).map(id => crew.tools[id].job)].filter(Boolean));
  const { crew: next, said } = brokenFor(crew, from, now);
  const people = { ...next.people }, things = { ...next.tools };
  for (const [post, id] of Object.entries(posts)) people[id] = { ...people[id], job: need, post };
  for (const id of Object.values(tools)) things[id] = { ...things[id], job: need };
  return { crew: { ...next, people, tools: things, jobs: { ...next.jobs, [need]: { kind, about, state: 'GATHERING', since: now, posts, tools, at: null, isEnding: null } } }, orders: [{ job: need, ids: [...Object.values(posts), ...Object.values(tools)], act: 'gather' }], said };
}

function tick(crew, board, now) {
  const needs = board.needs(), wanted = new Set(needs.map(n => n.id)), orders = [], said = [];
  const fresh = Object.fromEntries(needs.map(n => [n.id, crew.tries[n.id] ?? { openedAt: now, n: 0, notBefore: 0, isForHandler: false }]));
  let next = { ...crew, tries: { ...Object.fromEntries(Object.keys(crew.jobs).filter(id => crew.tries[id]).map(id => [id, crew.tries[id]])), ...fresh } };
  const take = (out) => { next = out.crew; orders.push(...(out.orders ?? [])); said.push(...out.said); };
  for (const id of Object.keys(next.jobs)) if (next.jobs[id]) take(safely(next, id, wanted.has(id), board, now));
  const open = needs.filter(n => next.tries[n.id]), plan = chosen(next, open, board, now);
  for (const g of plan.give) take(given(next, g, now));
  for (const b of plan.begin) take(called(next, b, open, now));
  return { crew: next, orders, said, late: plan.late };
}

/** All that is done for him is let go of, but a bar somebody has in his hands is put away first, and nothing that went wrong is held against him. */
function letGoOf(crew, sides, board, now) {
  const isHis = (id) => sides.includes(crew.jobs[id].about) && ['G', 'N', 'V'].includes(crew.jobs[id].kind) && !crew.jobs[id].isEnding;
  const next = Object.keys(crew.jobs).filter(isHis).reduce((c, id) => endOf(c, id, board, now, 'START_OVER').crew, crew), names = sides.flatMap(s => ['G', 'N', 'V'].map(k => k + s));
  return { ...next, tries: Object.fromEntries(Object.entries(next.tries).filter(([id]) => !names.includes(id))) };
}

const newCrew = (people, tools) => ({ jobs: {}, tries: {}, people: Object.fromEntries(people.map(({ id, jacket, cat = null }) => [id, { jacket, cat, job: null, post: null, idleSince: 0 }])), tools: Object.fromEntries(tools.map(({ id, what }) => [id, { what, job: null }])) });

module.exports = { tick, newCrew, letGoOf, membersOf };
