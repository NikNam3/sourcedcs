'use strict';

// The tugs, carts and people of a flight deck as the fact deckTeams keeps them, and the picture of them that everything about room and ways reads (movers.js: Teams). Pure.
//   Values { people: { id: Person }, tools: { id: Tool }, jobs, tries (jobs.js), needs: { side: ['FUEL', 'ARM'] }, off: { side: since when }, walked }
//     Person { home, jacket, cat, job, post, idleSince, at, way, since, goal, goalOf }   `goal` where he is to stand, null: nowhere in particular · `goalOf` the step it was given for
//     Tool   { what, job, home, at, way, since, goal, goalOf, state }              `state` of a TRACTOR the type of aircraft its tow bar is for, or null; of a HOSE STOWED, CARRIED, CONNECTED
//     off    the jets whose chocks and chains are off · walked  the window the deck was walked for (FOD)
//   newValues(plan, tugs)      all of them where they wait · viewOf(values, jets)  Teams · keyOf(job)  the step it is at, for `goalOf` · stepOf(job)  { flow, step }

const { FLOWS } = require('./flows.js');
const { newCrew } = require('./jobs.js');
const { KINDS } = require('./kinds.js');
const M = require('../movers.js');

const JACKETS = Object.freeze(['YELLOW', 'YELLOW', 'WHITE', 'WHITE', 'GREEN', 'GREEN']);
const HOSES = 4;
const point = ([f, r]) => ({ f, r });
const still = (at) => ({ at, way: null, since: null, goal: null, goalOf: null });

function newValues({ teams }, tugs) {
  const people = [...Object.entries(teams.people).flatMap(([cat, all]) => all.map((p, i) => ({ id: `P${cat}${i + 1}`, jacket: JACKETS[i], cat, at: point(p) }))),
    ...Object.entries(teams.others).flatMap(([jacket, all]) => all.map((p, i) => ({ id: `${jacket[0]}${i + 1}`, jacket, cat: null, at: point(p) })))];
  const tools = [...teams.tugs.slice(0, tugs).map((p, i) => ({ id: `T${i + 1}`, what: 'TRACTOR', at: point(p), state: i === tugs - 1 ? 'F14' : 'FA18' })), ...teams.carts.map((p, i) => ({ id: `C${i + 1}`, what: 'CART', at: point(p), state: null })),
    ...Array.from({ length: HOSES }, (_, i) => ({ id: `H${i + 1}`, what: 'HOSE', at: null, state: 'STOWED' }))];
  const crew = newCrew(people, tools), more = (all, extra) => Object.fromEntries(all.map(x => [x.id, extra(x)]));
  const put = more(people, x => ({ ...still(x.at), home: x.at })), set = more(tools, x => ({ ...still(x.at), home: x.at, state: x.state }));
  return { ...crew, people: Object.fromEntries(Object.entries(crew.people).map(([id, m]) => [id, { ...m, ...put[id] }])), tools: Object.fromEntries(Object.entries(crew.tools).map(([id, t]) => [id, { ...t, ...set[id] }])), needs: {}, off: {}, walked: null };
}

const stepOf = (job) => job.at?.at(-1) ?? null;
const keyOf = (job) => { const f = stepOf(job); return f ? `${f.flow}.${f.step} ${f.since}` : `gather ${job.since}`; };
const isAt = (job, flow, step) => { const f = stepOf(job); return f !== null && f.flow === flow && (step === undefined || f.step === step); };
/** Those jobs that belong to a jet carry its side number, as the ways of tows and pilots ask for it. */
const AT_JET = Object.freeze({ T: 'TOW', U: 'FUEL', L: 'ARM', G: 'GUIDE' });
const sideOf = (id, job) => (AT_JET[job.kind] ? job.about : id);

const STATES = Object.freeze({
  T: (job, jet) => (isAt(job, 'T', 'pull') && jet?.state === 'TOWED' ? 'TOWING' : isAt(job, 'SAFE') ? 'SECURING' : isAt(job, 'T', 'connect') ? 'ATTACHING' : isAt(job, 'T', 'chocksOff') ? 'UNCHAINING' : isAt(job, 'T', 'way') || isAt(job, 'T', 'again') || isAt(job, 'T', 'pull') ? 'READY' : 'CALLED'),
  U: (job) => (isAt(job, 'U', 'plug') || isAt(job, 'U', 'isFull') ? 'FUELLING' : 'CALLED'),
  L: (job, _, cart) => (isAt(job, 'L', 'load') ? 'LOADING' : !cart?.way ? 'CALLED' : isAt(job, 'L', 'home') ? 'RETURNING' : 'BRINGING'),
  G: (job) => (job.guide?.stoppedAt ? 'STOPPED' : 'CALLED'),
});
/** From when its tow bar is connected until it is off: the tug goes nowhere without the jet. */
const isOnBar = (job) => stepOf(job) !== null && !isAt(job, 'BAR') && !['bar', 'toJet', 'tips'].some(step => isAt(job, 'T', step));
const directorsOf = (job) => Object.keys(job.posts).sort().map(p => job.posts[p]);
/** Who has the pilot now, then the others in the order they will have him. */
const inTurn = (job) => { const all = directorsOf(job), i = (job.guide?.i ?? 0) % all.length; return [...all.slice(i), ...all.slice(0, i)]; };

function jobView(job, jets, { tools, off }) {
  const state = STATES[job.kind]?.(job, jets[job.about], tools[job.tools.CART]) ?? 'CALLED', { posts } = job, base = { kind: AT_JET[job.kind] ?? 'OTHER', state, since: stepOf(job)?.since ?? job.since, tug: job.kind === 'T' ? job.tools.TRACTOR : null, cart: job.tools.CART ?? null };
  if (job.kind === 'T') return { ...base, isOnBar: isOnBar(job), people: [posts.director, posts.bar, posts.chocks] };
  if (job.kind !== 'G') return { ...base, people: Object.values(posts) };
  const people = inTurn(job), g = job.guide;
  return g ? { ...base, since: g.stoppedAt ?? base.since, people, guide: { way: g.way, untilM: g.untilM.slice(g.i), isToCatapult: g.isToCatapult, freeAt: g.isToCatapult ? off[job.about] ?? null : 0 } } : { ...base, kind: 'OTHER', people };
}

const SEEN = new WeakMap(); // the same values and jets are asked for many times a second
function viewOf(values, jets) {
  const had = SEEN.get(values);
  if (had?.jets === jets) return had.view;
  const isIdle = (id) => KINDS[values.jobs[id].kind].lane === 'IDLE'; // to everybody else he is free
  const side = (m) => (m.job === null || isIdle(m.job) ? null : sideOf(m.job, values.jobs[m.job])), mover = (role, m, home, cat = null) => ({ role, home, cat, at: m.at, way: m.way, since: m.since, side: side(m), look: m.goal?.h ?? null });
  const tools = (what, role) => Object.fromEntries(Object.entries(values.tools).filter(([, t]) => t.what === what).map(([id, t]) => [id, mover(role, t, t.home)]));
  const view = { tugs: tools('TRACTOR', 'TUG'), carts: tools('CART', 'CART'), people: Object.fromEntries(Object.entries(values.people).map(([id, m]) => [id, mover(m.jacket === 'YELLOW' ? 'DIRECTOR' : 'HANDLER', m, m.home, m.cat)])),
    jobs: Object.fromEntries(Object.entries(values.jobs).filter(([id]) => !isIdle(id)).map(([id, job]) => [sideOf(id, job), jobView(job, jets, values)])), needs: values.needs };
  SEEN.set(values, { jets, view });
  return view;
}

/** What differs, as the fact's kind `change` has it: null for what is gone. */
function changesFrom(before, after) {
  const out = {}, same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
  for (const g of ['people', 'tools', 'jobs', 'tries', 'needs', 'off']) {
    const its = {};
    for (const id of new Set([...Object.keys(before[g]), ...Object.keys(after[g])])) if (!same(before[g][id], after[g][id])) its[id] = after[g][id] ?? null;
    if (Object.keys(its).length) out[g] = its;
  }
  if (before.walked !== after.walked) out.walked = after.walked;
  return Object.keys(out).length ? out : null;
}
function changed(values, changes) {
  const out = { ...values };
  for (const [g, its] of Object.entries(changes)) out[g] = g === 'walked' ? its : Object.fromEntries(Object.entries({ ...values[g], ...its }).filter(([, x]) => x !== null));
  return out;
}

const roleOf = (values, id) => (values.people[id] ? (values.people[id].jacket === 'YELLOW' ? 'DIRECTOR' : 'HANDLER') : values.tools[id].what === 'TRACTOR' ? 'TUG' : 'CART');
const EMPTY = Object.freeze({ people: {}, tools: {}, jobs: {}, tries: {}, needs: {}, off: {}, walked: null });

module.exports = { EMPTY, newValues, viewOf, changesFrom, changed, stepOf, keyOf, isAt, inTurn, directorsOf, roleOf, isMoving: M.isMoving, FLOWS };
