'use strict';

// Work on a tow bar or on a jet's chocks (state pages H and C): it begins when those who do it stand there, and is over when the thing says so. Pure.
//   worked(deck, now, isAtWork)     the values with what has begun or is done · isWorkDone(deck, id, job, step)   the thing says what it was to say
//   settled(deck, now)    the values with what nobody works on any more as it was before, and what the jets themselves have changed: one that lands has neither bar nor chocks

const { barOn, barOnTool, barOfJob, racksWithRoom, rackAtParking } = require('./bars.js');
const { CHOCKS_MS, chocksOf } = require('./chocks.js');
const { stepOf, keyOf, FLOWS } = require('./state.js');
const { whoOf } = require('./kinds.js');

const BAR_MS = 15_000;
/** What it is while somebody works on it: from what it was to what it will be. */
const BEING = Object.freeze({
  STOWED: { CARRIED: 'BEING PICKED UP' }, CARRIED: { CONNECTED: 'BEING CONNECTED', STOWED: 'BEING STOWED', 'ON THE TRACTOR': 'BEING PUT ON THE TRACTOR' },
  CONNECTED: { HOOKED: 'BEING HOOKED', CARRIED: 'BEING DISCONNECTED' }, HOOKED: { CONNECTED: 'BEING UNHOOKED' }, 'ON THE TRACTOR': { HOOKED: 'BEING HOOKED', CARRIED: 'BEING DISCONNECTED' },
});
const WILL_BE = Object.freeze({ 'BEING PICKED UP': 'CARRIED', 'BEING DISCONNECTED': 'CARRIED', 'BEING CONNECTED': 'CONNECTED', 'BEING UNHOOKED': 'CONNECTED', 'BEING HOOKED': 'HOOKED', 'BEING STOWED': 'STOWED', 'BEING PUT ON THE TRACTOR': 'ON THE TRACTOR' });
const wasBefore = (b) => ({ 'BEING PICKED UP': 'STOWED', 'BEING UNHOOKED': 'HOOKED', 'BEING HOOKED': b.jet ? 'CONNECTED' : 'ON THE TRACTOR', 'BEING DISCONNECTED': b.jet ? 'CONNECTED' : 'ON THE TRACTOR' })[b.state] ?? 'CARRIED';

/** The step it is at, if that is work on one of these. */
function workOf(job) {
  const f = job && stepOf(job), s = f && FLOWS[f.flow].steps[f.step];
  return f?.isBegun && s.act === 'work' && ['H', 'C'].includes(s.thing) ? s : null;
}
/** The bar a job works on: the one its people have or were promised, else that on its jet, else that on its tractor. */
const barFor = (crew, id, job) => barOfJob(crew, id) ?? barOn(crew, job.about) ?? barOnTool(crew, job.tools.TRACTOR);
const isWorkDone = ({ crew }, id, job, s) => (s.thing === 'C' ? chocksOf(crew, job.about).state === s.state : barFor(crew, id, job)?.[1].state === s.state);

function done(b, state, id, job, now) {
  const free = { ...b, state, since: now, jet: null, rack: null, tool: null, job: null };
  return { ...free, ...{ CARRIED: { job: id }, STOWED: { rack: b.rack, job: id }, CONNECTED: { jet: job.about }, HOOKED: { jet: job.about, tool: job.tools.TRACTOR }, 'ON THE TRACTOR': { tool: job.tools.TRACTOR } }[state] };
}

/** `isAtWork(ids, key)`: they stand where that step has them. */
function worked(deck, now, isAtWork) {
  let values = deck.crew;
  for (const [id, job] of Object.entries(values.jobs)) {
    const s = workOf(job), isThere = () => isAtWork(whoOf(job, s.who), keyOf(job));
    if (!s) continue;
    if (s.thing === 'C') {
      const side = job.about, c = chocksOf(values, side), being = s.state === 'OFF' ? 'BEING TAKEN OFF' : 'BEING PUT ON', put = (state, by) => { values = { ...values, chocks: { ...values.chocks, [side]: { state, since: now, job: by } } }; };
      if (c.job === id && c.state === being) { if (now - c.since >= CHOCKS_MS[s.state]) put(s.state, null); } else if (c.job === null && c.state !== s.state && isThere()) put(being, id);
      continue;
    }
    const [no, b] = barFor(values, id, job) ?? [], put = (bar) => { values = { ...values, bars: { ...values.bars, [no]: bar } }; };
    if (!b || b.state === s.state) continue;
    if (WILL_BE[b.state] === s.state) { if (now - b.since >= BAR_MS) put(done(b, s.state, id, job, now)); } else if (BEING[b.state]?.[s.state] && isThere()) put({ ...b, state: BEING[b.state][s.state], since: now, job: id });
  }
  return values;
}

function settled(deck, now) {
  const { crew, jets, plan } = deck, bars = { ...crew.bars }, chocks = { ...crew.chocks }, isAt = (job, state, thing) => { const s = workOf(crew.jobs[job]); return s?.thing === thing && s.state === state; };
  const landed = (side) => jets[side]?.state === 'OUT' && deck.units.some(u => u.unit === jets[side].unit && u.isLanded);
  const stow = (id, p) => { bars[id] = { ...bars[id], state: 'STOWED', since: now, jet: null, tool: null, job: null, rack: p ? racksWithRoom({ plan, crew: { bars } }, p)[0] : rackAtParking(plan, bars) }; };
  for (const [id, b] of Object.entries(crew.bars)) {
    const job = crew.jobs[b.job] ?? null, flow = job && stepOf(job)?.flow;
    if (WILL_BE[b.state] && !isAt(b.job, WILL_BE[b.state], 'H')) { const state = wasBefore(b); bars[id] = { ...b, state, since: now, job: state === 'CARRIED' && job ? b.job : null }; }
    if (bars[id].state === 'STOWED' && b.job !== null && !['BAR', 'AWAY'].includes(flow)) bars[id] = { ...bars[id], job: null };
    if (b.state === 'HOOKED' && crew.jobs[`T${b.jet}`]?.tools.TRACTOR !== b.tool) bars[id] = { ...b, state: 'CONNECTED', since: now, tool: null }; // nobody let go of it, and the tractor is gone
    if ((bars[id].state === 'CARRIED' && !job) || (bars[id].state === 'CONNECTED' && landed(b.jet))) stow(id, jets[b.jet]?.at);
  }
  for (const [side, j] of Object.entries(jets)) { // below it has its bar on again: it comes up with it
    const id = j.state === 'HANGAR' && !Object.values(bars).some(b => b.jet === side) ? Object.keys(bars).find(x => bars[x].type === j.type && bars[x].state === 'STOWED' && bars[x].job === null) : null;
    if (id) bars[id] = { ...bars[id], state: 'CONNECTED', since: now, jet: side, rack: null };
  }
  for (const [side, c] of Object.entries(crew.chocks)) {
    if (c.state === 'BEING TAKEN OFF' && !isAt(c.job, 'OFF', 'C')) chocks[side] = { state: 'ON', since: now, job: null };
    if (c.state === 'BEING PUT ON' && !isAt(c.job, 'ON', 'C')) chocks[side] = { state: 'OFF', since: now, job: null };
    if (!['OUT', 'TOWED'].includes(jets[side]?.state) && !crew.jobs[`T${side}`]) delete chocks[side]; // one that stands has them on
  }
  for (const side of Object.keys(jets)) if (landed(side) && !chocks[side]) chocks[side] = { state: 'OFF', since: now, job: null };
  return { ...crew, bars, chocks };
}

module.exports = { worked, isWorkDone, settled };
