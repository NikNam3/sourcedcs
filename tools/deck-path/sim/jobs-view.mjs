// The deck chief's list for the page: every job that waits and why, every one under way and what it does now, and how many pass the time. Only reads; the rules are crc-sync's.
//   jobsView(deck, now, noWay)   { waiting: [{ id, name, about, sec, why, isBad, lane }], running: [{ id, name, about, sec, step, people, tools, lane }], idle: [{ name, people }], free }
const { KINDS } = require('CRC/src/flight/ship/deck/crew/kinds.js'), { FLOWS } = require('CRC/src/flight/ship/deck/crew/flows.js'), { ordered } = require('CRC/src/flight/ship/deck/crew/schedule.js');

const BY_ID = [['CRASH', 'CRASH'], ['FOD', 'FOD'], ['HOT', 'HOT'], ['T', 'T'], ['U', 'U'], ['L', 'L'], ['W', 'WATCH'], ['E', 'ELEV'], ['G', 'G'], ['N', 'N'], ['V', 'V'], ['S', 'S'], ['R', 'R']]; // how needs.js names them
const NAME = { CRASH: 'Crash', FOD: 'FOD walk', HOT: 'Tug on standby', T: 'Tow', U: 'Fuel', L: 'Weapons', WATCH: 'Wing watchers', ELEV: 'Elevator', G: 'Guide', N: 'Send off', V: 'Receive', S: 'Catapult', R: 'Landing crew' };
const THING = { H: 'tow bar', C: 'chocks', O: 'hose', W: 'weapons' }, TOOL = { TRACTOR: 'a tug', HOSE: 'a hose', CART: 'a weapons cart' };
const kindOf = (id) => { const [p, kind] = BY_ID.find(([x]) => id.startsWith(x)) ?? []; return kind && { kind, about: id.slice(p.length) }; };
const aboutOf = (kind, about) => (['FOD', 'R', 'HOT'].includes(kind) ? '' : String(about));

function stepWords(job) {
  if (job.state !== 'WORKING') return { GATHERING: 'people on their way', PAUSED: 'paused' }[job.state] ?? job.state.toLowerCase().replaceAll('_', ' ');
  const f = job.at?.at(-1), s = f && FLOWS[f.flow]?.steps[f.step];
  if (!s) return '';
  return { go: () => `to the ${s.where}`.replace('to the beside', 'beside').replace('to the round', 'round').replace('to the a ', 'to a '), work: () => `${THING[s.thing] ?? s.thing}: ${s.state.toLowerCase()}`, wait: () => `until ${s.until}`, signal: () => `signals ${s.what}`, ask: () => s.question, hand: () => `hands over ${s.to ?? ''}`, assign: () => 'takes over the catapult', call: () => FLOWS[s.flow].name.toLowerCase(), end: () => 'done' }[s.act]?.() ?? s.act;
}

function whyWaiting(deck, { id, kind, about }, now, noWay) {
  const { crew } = deck, tried = crew.tries[id], k = KINDS[kind], isFree = (m) => m.job === null || KINDS[crew.jobs[m.job].kind].lane === 'IDLE';
  if (tried.n > 0 && tried.notBefore > now) return { why: `broken off ${tried.n}×, again in ${Math.ceil((tried.notBefore - now) / 1000)} s`, isBad: tried.isForHandler };
  if (noWay[about]?.length) return { why: `in the way: ${noWay[about].join(', ')}`, isBad: true };
  const tool = k.tools.find(w => Object.values(crew.tools).filter(t => t.what === w && isFree(t)).length <= (w === 'TRACTOR' && k.lane === 'PLANNED' ? 1 : 0));
  if (tool) return { why: `waits for ${TOOL[tool] ?? tool.toLowerCase()}`, isBad: false };
  const free = Object.values(crew.people).filter(isFree), short = k.posts.some(p => k.posts.filter(q => q.jackets === p.jackets).length > free.filter(m => p.jackets.includes(m.jacket)).length);
  if (short) return { why: 'waits for people', isBad: false };
  return { why: kind === 'T' ? 'waits for a clear way' : 'next', isBad: false };
}

export function jobsView(deck, now, noWay = {}) {
  const { crew } = deck, isIdle = (j) => KINDS[j.kind].lane === 'IDLE', since = (t) => Math.max(0, Math.round((now - t) / 1000));
  const open = Object.keys(crew.tries).filter(id => !crew.jobs[id] && kindOf(id)).map(id => ({ id, ...kindOf(id), openedAt: crew.tries[id].openedAt, dueAt: null, isFirst: deck.asked?.first?.includes(kindOf(id).about) ?? false }));
  const waiting = ordered(open).map(({ need: n }) => ({ id: n.id, name: NAME[n.kind], about: aboutOf(n.kind, n.about), sec: since(n.openedAt), lane: KINDS[n.kind].lane, isFirst: n.isFirst, ...whyWaiting(deck, n, now, noWay) }));
  const running = Object.entries(crew.jobs).filter(([, j]) => !isIdle(j)).map(([id, j]) => ({ id, name: NAME[j.kind], about: aboutOf(j.kind, j.about), sec: since(j.since), lane: KINDS[j.kind].lane, step: stepWords(j), people: Object.values(j.posts), tools: Object.values(j.tools) })).sort((a, b) => (a.lane === b.lane ? b.sec - a.sec : a.lane === 'NOW' ? -1 : 1));
  const kinds = Object.keys(KINDS).filter(k => KINDS[k].lane === 'IDLE'), of = (k) => Object.values(crew.jobs).filter(j => j.kind === k).flatMap(j => Object.values(j.posts));
  const idle = [...kinds.map(k => ({ id: k, name: FLOWS[k].name, people: of(k) })), { id: 'NOTHING', name: 'Between two', people: Object.keys(crew.people).filter(id => crew.people[id].job === null) }].filter(x => x.people.length);
  return { waiting, running, idle };
}
