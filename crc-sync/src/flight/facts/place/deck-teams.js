'use strict';

// deckTeams, a place fact of a ship: her tugs, carts, hoses and deck crew, and the jobs they are at (docs/adr/0237, 0239; CV NATOPS 7.4). The parts are named in ship/deck/crew/state.js; what is due and who
// does it is worked out in ship/deck/crew/drive.js. Without `teams` in her file it stays empty.
// Kinds, the world alone: `begin { values }` all of them where they wait, `change { changes }` what is another way now: { people, tools, jobs, tries, needs, bars, chocks } by id, null what is gone, and `walked`.
// One kind, for a second of the deck is one change: a job that ends frees its people and calls the next in the same moment, and nothing in between is ever seen.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { EMPTY, changed } = require('../../ship/deck/crew/state.js');
const { KINDS } = require('../../ship/deck/crew/kinds.js');
const { FLOWS } = require('../../ship/deck/crew/flows.js');

const WORLD = Object.freeze({ by: 'world' });
const JACKETS = Object.freeze(['YELLOW', 'BROWN', 'WHITE', 'GREEN']), TOOLS = Object.freeze(['TRACTOR', 'HOSE', 'CART']);
const BARS = Object.freeze(['STOWED', 'BEING PICKED UP', 'CARRIED', 'BEING CONNECTED', 'CONNECTED', 'BEING HOOKED', 'HOOKED', 'BEING UNHOOKED', 'BEING DISCONNECTED', 'BEING STOWED', 'BEING PUT ON THE TRACTOR', 'ON THE TRACTOR']), CHOCKS = Object.freeze(['ON', 'BEING TAKEN OFF', 'OFF', 'BEING PUT ON']);
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isExactly = (x, keys) => isPlain(x) && Object.keys(x).sort().join() === [...keys].sort().join();
const isPoint = (p) => isPlain(p) && Number.isFinite(p.f) && Number.isFinite(p.r);
const isOn = (m) => (m.way === null ? m.since === null || Number.isFinite(m.since) : Array.isArray(m.way) && m.way.length > 0 && m.way.every(isPoint) && Number.isFinite(m.since)) && (m.goal === null || isPoint(m.goal)) && (m.goalOf === null || typeof m.goalOf === 'string');
const PERSON = ['home', 'jacket', 'cat', 'job', 'post', 'idleSince', 'at', 'way', 'since', 'goal', 'goalOf'], TOOL = ['what', 'job', 'home', 'at', 'way', 'since', 'goal', 'goalOf', 'state'];
const JOB = ['kind', 'about', 'state', 'since', 'posts', 'tools', 'at', 'isEnding'];

const isPerson = (m) => isExactly(m, PERSON) && JACKETS.includes(m.jacket) && isPoint(m.at) && isPoint(m.home) && isOn(m) && Number.isFinite(m.idleSince);
const isTool = (t) => isExactly(t, TOOL) && TOOLS.includes(t.what) && (t.what === 'HOSE' ? t.at === null : isPoint(t.at) && isPoint(t.home)) && isOn(t);
const isName = (x) => x === null || typeof x === 'string';
const isBar = (b) => isExactly(b, ['type', 'state', 'since', 'jet', 'rack', 'tool', 'job']) && typeof b.type === 'string' && BARS.includes(b.state) && Number.isFinite(b.since) && [b.jet, b.tool, b.job].every(isName) && (b.rack === null || Number.isInteger(b.rack));
const isChocks = (c) => isExactly(c, ['state', 'since', 'job']) && CHOCKS.includes(c.state) && Number.isFinite(c.since) && isName(c.job);
const isJob = (j) => isPlain(j) && isExactly({ ...j, guide: 0 }, [...JOB, 'guide']) && Object.hasOwn(KINDS, j.kind) && ['GATHERING', 'WORKING'].includes(j.state) && Number.isFinite(j.since) && isPlain(j.posts) && isPlain(j.tools)
  && (j.at === null || (Array.isArray(j.at) && j.at.every(f => FLOWS[f.flow]?.steps[f.step] && Number.isFinite(f.since))));

/** What is wrong, or null: nobody is in a job that is not there, and a job has everybody it names. */
function problemOf(v) {
  if (!isExactly(v, Object.keys(EMPTY)) || !['people', 'tools', 'jobs', 'tries', 'needs', 'bars', 'chocks'].every(k => isPlain(v[k]))) return `carries exactly { ${Object.keys(EMPTY).join(', ')} }`;
  const odd = Object.keys(v.people).find(id => !isPerson(v.people[id])) ?? Object.keys(v.tools).find(id => !isTool(v.tools[id])) ?? Object.keys(v.jobs).find(id => !isJob(v.jobs[id])) ?? Object.keys(v.bars).find(id => !isBar(v.bars[id])) ?? Object.keys(v.chocks).find(id => !isChocks(v.chocks[id]));
  if (odd) return `${odd} is not as it has to be`;
  const all = { ...v.people, ...v.tools }, lost = Object.keys(all).find(id => all[id].job !== null && !v.jobs[all[id].job]);
  if (lost) return `${lost} is in a job that is over`;
  const short = Object.keys(v.jobs).find(id => [...Object.values(v.jobs[id].posts), ...Object.values(v.jobs[id].tools)].some(x => all[x]?.job !== id));
  if (short) return `${short} names somebody who is not in it`;
  const what = Object.entries(v.needs).find(([, w]) => !Array.isArray(w) || !w.every(x => ['FUEL', 'ARM'].includes(x)));
  return what ? `what ${what[0]} needs` : null;
}

const kind = (arg, next) => (fact, args) => {
  const bad = checkArgs(args, { required: [arg] });
  if (bad) return bad;
  const values = isPlain(args[arg]) ? next(fact.values, args[arg]) : null, problem = values ? problemOf(values) : arg;
  return problem ? refuse('BAD_ARGS', { detail: problem }) : { state: fact.state, values };
};

module.exports = defineFact({
  name: 'deckTeams',
  placeKinds: ['ship'],
  isServerOnly: true,
  states: ['KNOWN'],
  initial: () => ({ state: 'KNOWN', values: structuredClone(EMPTY) }),
  transitions: { begin: kind('values', (_, v) => structuredClone(v)), change: kind('changes', (v, c) => (Object.keys(c).every(k => Object.hasOwn(EMPTY, k)) ? changed(v, structuredClone(c)) : null)) },
  writers: { begin: WORLD, change: WORLD },
  cites: { begin: 'local', change: 'CV NATOPS 7.4.3' },
  persist: { version: 2, check: ({ values }) => { const problem = problemOf(values); return problem ? `deckTeams ${problem}` : null; } },
});
