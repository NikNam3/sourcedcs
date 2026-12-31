'use strict';

// The crew of a flight deck, second by second: what is due of it as world inputs (docs/adr/0237, 0239). Pure. The deck chief's jobs (jobs.js) on the deck as it is (board.js), and the ways they walk (walk.js).
//   crewDue(deck, { tugs, use, going, windows, now, think })   { crew: [[kind, args]], jets: [[kind, args]] } for the facts deckTeams and deckJets, one step of it: asked again until nothing is due
//   followDue(deck, side, now)   the change before that tow takes another way, or null: where its team is is known
//   isLetGo(deck, side) · isSecured(deck, sides)   nobody works at them any more: a tow is over for the deck, an elevator may take them

const G = require('../geometry.js');
const M = require('../movers.js');
const C = require('../crew-room.js');
const { leadIn } = require('../pilot-way.js');
const { isDone: isAtEnd, PASSED_M, OFF_M } = require('../directing.js');
const { newValues, changesFrom, stepOf, keyOf, isAt, viewOf, roleOf } = require('./state.js');
const { FLOWS } = require('./flows.js');
const { tick, letGoOf } = require('./jobs.js');
const { whoOf, KINDS } = require('./kinds.js');
const { boardOf, begun, isTowEnded } = require('./board.js');
const { needsOf, servicesFor } = require('./needs.js');
const { goalsFor, unitOf, placeOfJet } = require('./places.js');
const { reachedOn } = require('./reached.js');
const { walkChange } = require('./walk.js');
const { withPastime } = require('./pastimes.js');
const { groundFor, firstPlaces } = require('./lee.js');

const STANDS_M = 1.5, BY_HAND_TRIES = 3, NO_WAY_MS = 20_000;

const withMovers = (values, changes) => {
  const out = { ...values, people: { ...values.people }, tools: { ...values.tools } };
  for (const [id, c] of Object.entries(changes)) { const g = out.people[id] ? 'people' : 'tools'; out[g][id] = { ...out[g][id], ...c }; }
  return out;
};
const withJob = (values, id, more) => ({ ...values, jobs: { ...values.jobs, [id]: { ...values.jobs[id], ...more } } });
const on = (deck, crew) => ({ ...deck, crew, teams: viewOf(crew, deck.jets) });
const membersOf = (job) => [...Object.values(job.posts), ...Object.values(job.tools)];

/** Those who went along with a jet or a cart stand where that brought them. */
function broughtBy(deck, now) {
  let values = deck.crew;
  for (const [id, job] of Object.entries(deck.crew.jobs)) {
    if (job.kind === 'T' && !isAt(job, 'T', 'pull')) { // each metre of the tow is worked out from where they stand
      const all = { ...values.people, ...values.tools }, there = membersOf(job).filter(x => all[x].way && !M.isMoving({ ...all[x], role: roleOf(values, x) }, now));
      if (there.length) values = withMovers(values, Object.fromEntries(there.map(x => [x, { at: all[x].way.at(-1), way: null, since: null }])));
    }
    const isTowed = isAt(job, 'T', 'pull') && deck.jets[job.about]?.state === 'TOWED' && isTowEnded(deck, job.about, now) && values.tools[job.tools.TRACTOR].since !== now;
    const cart = values.tools[job.tools.CART], isPushed = cart?.way && !M.isMoving({ ...cart, role: 'CART' }, now);
    if (!isTowed && !isPushed) continue;
    const at = C.placesOf(deck, now);
    values = withMovers(values, Object.fromEntries(membersOf(job).filter(x => at[x]).map(x => [x, { at: { f: at[x].f, r: at[x].r }, way: null, since: now, goal: isPushed ? { f: at[x].f, r: at[x].r } : null }])));
  }
  return values;
}

/** How a pilot is led: his way is looked for once, forgotten when he leaves it. */
function guided(deck, going, use, now, think) {
  let values = deck.crew;
  for (const [id, job] of Object.entries(values.jobs)) {
    if (job.kind !== 'G') continue;
    const its = going.find(g => g.side === job.about), u = unitOf(deck, job.about);
    let g = job.guide ?? null;
    if (g && (!its || !u || g.isToCatapult !== its.isToCatapult || (its.isToCatapult && G.gap(its.places[0], g.way.at(-1)) > 3))) g = null;
    if (g) {
      const { alongM, offM } = leadIn(g.way, u), i = g.untilM.findIndex(m => alongM <= m - PASSED_M), isEnd = isAtEnd(g.way, u), hasMoved = !g.stoodAt || G.gap(g.stoodAt, u) > STANDS_M;
      g = offM > OFF_M ? null : { ...g, i: i < 0 ? g.untilM.length - 1 : i, stoppedAt: isEnd ? g.stoppedAt ?? now : null, ...(hasMoved ? { stoodAt: { f: u.f, r: u.r }, stoodSince: now } : {}) };
    }
    if (!g && its && u && its.places.length) {
      const led = think('guide', { side: job.about, places: its.places, isAnyHeading: !its.isToCatapult, use, now })?.led;
      if (led) g = { ...led, i: 0, isToCatapult: its.isToCatapult, stoppedAt: null, stoodAt: { f: u.f, r: u.r }, stoodSince: now };
    }
    if (JSON.stringify(g) !== JSON.stringify(job.guide ?? null)) values = withJob(values, id, { guide: g });
  }
  return values;
}

/** Everybody at a step that goes somewhere knows his place. */
function placed(deck, use, now) {
  let values = deck.crew;
  for (const [id, job] of Object.entries(values.jobs)) {
    const f = stepOf(job), key = keyOf(job), act = f && FLOWS[f.flow].steps[f.step].act;
    if (f && act !== 'go' && !(job.kind === 'R' && f.step === 'isClosed')) continue;
    if (isAt(job, 'T', 'pull')) continue;
    const members = membersOf(job).filter(x => values.tools[x]?.what !== 'HOSE'), isGiven = members.some(x => (values.people[x] ?? values.tools[x]).goalOf === key), isAny = members.some(x => { const m = values.people[x] ?? values.tools[x]; return m.goalOf === key && m.goal === null; });
    if (isGiven && !(isAny && job.kind !== 'FOD' && Math.floor(now / 1000) % 5 === 0)) continue;
    const goals = goalsFor(on(deck, values), use, now, id, f ? { ...job, at: [...job.at.slice(0, -1), { ...f, who: FLOWS[f.flow].steps[f.step].who }] } : job);
    values = withMovers(values, Object.fromEntries(Object.entries(goals).filter(([x]) => values.people[x] || values.tools[x]).map(([x, goal]) => [x, { goal, goalOf: key }])));
  }
  return values;
}

/** Whoever is free has no place to be at any more. */
function let_go(values) {
  const loose = Object.fromEntries([...Object.entries(values.people), ...Object.entries(values.tools)].filter(([, m]) => m.job === null && (m.goal !== null || m.goalOf !== null)).map(([id]) => [id, { goal: null, goalOf: null }]));
  return Object.keys(loose).length ? withMovers(values, loose) : values;
}

function onceDone(values, said, before) {
  let out = values;
  for (const s of said.filter(x => x.what === 'DONE')) {
    const job = before.jobs[s.job], what = { U: 'FUEL', L: 'ARM' }[job?.kind];
    if (what) out = { ...out, needs: { ...out.needs, [job.about]: (out.needs[job.about] ?? []).filter(w => w !== what) } };
    if (job?.kind === 'FOD') out = { ...out, walked: job.about };
  }
  return out;
}

const idsOf = (job, who) => (who ? whoOf(job, who).filter(Boolean) : []);

/** Every team stands at its jet and has found no way for a while: then it is asked who makes room, theirs among them (stuck.js), or all would wait for ever. */
const isAllWaiting = (deck, use, now, think) => Object.values(deck.crew.jobs).filter(j => j.kind === 'T').every((j) => {
  if (isAt(j, 'T', 'way')) return now - j.at.at(-1).since >= NO_WAY_MS;
  return ['chocksOff', 'again', 'pull'].some(step => isAt(j, 'T', step)) && think('start', { use, now, only: [j.about] })?.side !== j.about; // it went on for such an answer
});
/** The next jet to be towed that has a way, so that no team waits beside one that has none. */
function nextTow(deck, use, now, think) {
  if (deck.isRespotDue || !Object.values(deck.jets).some(j => j.state === 'STANDING' && j.queue !== null)) return null;
  const has = Object.values(deck.crew.jobs).filter(j => j.kind === 'T').map(j => j.about), isRolling = Object.values(deck.jets).some(j => j.state === 'TOWED');
  for (const side of deck.asked?.first ?? []) { // HANDLER's first, where it has a way
    if (has.includes(side) || deck.jets[side]?.state !== 'STANDING' || deck.jets[side].queue === null) continue;
    const its = think('start', { use, now, only: [side] });
    if (its?.side === side) return its;
  }
  return think('start', { use, now, ...(isRolling || (has.length && !isAllWaiting(deck, use, now, think)) ? { not: has } : {}) });
}

function towInputs(deck, next, use, now, think) {
  if (next?.moves) return [['park', next]];
  if (next && deck.jets[next.side].queue === null) return [['park', { moves: [{ side: next.side, to: next.to }] }]]; // one that is parked makes way (stuck.js)
  if (next?.to && G.gap(deck.jets[next.side].at, next.to) < 1) return [['start', next]];
  for (const job of Object.values(deck.crew.jobs)) {
    if (!isAt(job, 'T', 'pull') || deck.jets[job.about]?.state !== 'STANDING' || deck.jets[job.about].queue === null) continue;
    const found = next?.side === job.about ? next : think('start', { use, now, only: [job.about] });
    if (found?.side === job.about) return [['start', found]];
  }
  const tried = next && deck.crew.tries[`T${next.side}`]; // no team gets to it, and nothing else goes on: it is pushed by hand, or the deck would wait for ever
  return tried?.n >= BY_HAND_TRIES && !Object.values(deck.crew.jobs).some(j => j.kind === 'T') ? [['start', next]] : [];
}

function firstValues(deck, use, tugs, now) {
  const values = newValues(deck.plan, tugs), d = on(deck, values), isGround = groundFor(d, use, C.sweeper(d, now, null, Infinity)), isReached = reachedOn(d);
  return withMovers(values, Object.fromEntries(Object.entries(firstPlaces(deck, Object.keys(values.people), p => isGround(p) && isReached(p))).map(([id, at]) => [id, { at, home: at }])));
}

function crewDue(deck, { tugs, use, going, windows, now, think, quietMs }) {
  if (Object.values(deck.crew.tools).filter(t => t.what === 'TRACTOR').length !== tugs) return { crew: [['begin', { values: firstValues(deck, use, tugs, now) }]], jets: [] };
  if (deck.asked?.again.length) { // HANDLER: they let go of him first, then the chief sees anew what he needs
    const dropped = changesFrom(deck.crew, letGoOf(deck.crew, deck.asked.again, now));
    return { crew: dropped ? [['change', { changes: dropped }]] : [], jets: [], isAgain: !dropped };
  }
  const before = deck.crew, next = nextTow(deck, use, now, think);
  let d = on(deck, broughtBy(deck, now));
  d = on(d, guided(d, going, use, now, think));
  d = on(d, { ...d.crew, needs: servicesFor(d), off: Object.fromEntries(Object.entries(d.crew.off).filter(([s]) => ['OUT', 'STANDING', 'TOWED'].includes(d.jets[s]?.state))) });
  const needs = needsOf(d, { use, going, windows, next: next?.side ?? null, now }), { needs: services, off, walked, ...jobs } = d.crew;
  const out = tick(jobs, boardOf(d, { needs, use, next, going, now, think, idsOf }), now);
  let values = onceDone({ ...out.crew, needs: services, off, walked }, out.said, d.crew);
  for (const o of out.orders) values = begun(values, o, now);
  for (const [id, t] of Object.entries(values.tools)) if (t.state === 'NEXT') values = withMovers(values, { [id]: { state: deck.jets[values.jobs[t.job]?.about]?.type ?? 'FA18' } });
  values = let_go(values);
  values = { ...values, ...withPastime(on(d, values), { isGround: groundFor(d, use, C.sweeper(d, now, null, Infinity)), quietMs, now }) };
  values = placed(on(d, values), use, now);
  const changes = changesFrom(before, values);
  if (changes) return { crew: [['change', { changes }]], jets: [], said: out.said };
  const jets = towInputs(deck, next, use, now, think);
  if (jets.length) return { crew: [], jets };
  const walk = walkChange(deck, use, now);
  return { crew: walk ? [['change', { changes: walk }]] : [], jets: [] };
}

function followDue(deck, side, now) {
  const job = deck.crew?.jobs[`T${side}`];
  if (!job || deck.teams.jobs[side]?.state !== 'TOWING' || deck.crew.tools[job.tools.TRACTOR].since === now) return null;
  const at = C.placesOf(deck, now), values = withMovers(deck.crew, Object.fromEntries(membersOf(job).map(id => [id, { at: { f: at[id].f, r: at[id].r }, way: null, since: now }])));
  return ['change', { changes: changesFrom(deck.crew, values) }];
}

const isLetGo = ({ teams }, side) => teams?.jobs[side]?.state !== 'TOWING';
const isSecured = ({ teams }, sides) => !teams || !sides.some(s => Object.hasOwn(teams.jobs, s));

module.exports = { crewDue, followDue, isLetGo, isSecured, KINDS, placeOfJet, roleOf };
