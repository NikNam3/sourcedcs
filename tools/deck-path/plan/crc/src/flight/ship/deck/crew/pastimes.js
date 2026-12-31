'use strict';

// What people on a flight deck do while nobody needs them: small jobs of the lane IDLE, below everything else (human, 2026-12-30). Pure. The deck chief keeps some of every kind going; whoever a real job
// needs leaves his at once, and the others in it go on (jobs.js). Each has its flow in flows.json, as every job has.
//   withPastime(deck, { use, isGround, quietMs, now })   the crew with one more of them begun, or null: one a second, so nobody sets out in step
//   pastimeGoals(deck, job, step, isGround, now)         { person: { f, r, h } } where he is to stand, and look
//   isPastimeOver(deck, use, job, now)                   what it was about is gone, or his place is closed, or there is no way to it
//   isLongEnough(job, frame, now) · isRested(id, job, now)   the time at one place · the whole of it
// A place is always beside something (lee.js); on open deck one only walks, and to somewhere.

const G = require('../geometry.js');
const M = require('../movers.js');
const { apart, noseOf, beside, awayFrom, standingOn, NEED_M } = require('../crew-near.js');
const { TYPES } = require('../types.js');
const { isShut } = require('../foot-way.js');
const { reachedOn } = require('./reached.js');
const { leeOf, edgeOf, besideLeaving } = require('./lee.js');
const { KINDS } = require('./kinds.js');
const { FLOWS } = require('./flows.js');
const { begin } = require('./flow-run.js');
const { left } = require('./leaving.js');

const S = 1000, MIN = 60 * S, PAUSE_MS = [3 * S, 9 * S], FAR_M = 95, HIS_OWN = 0.45, TASTE_M = 28, MATE_M = 35, ROOM_M = 2.6, AMBLE_M = 1, ELSEWHERE_M = 5, NO_WAY_MS = 15 * S, QUIET_MS = 20 * MIN, TRIES = 10;
// of a hundred who are free: while there is something going on, and in a long break
const SHARE = Object.freeze({ BREAK: 24, TALK: 32, LOOK: 12, CHAINS: 9, FETCH: 8, VIEW: 7, BYTUG: 8 }), SHARE_QUIET = Object.freeze({ BREAK: 32, TALK: 38, LOOK: 7, CHAINS: 5, FETCH: 4, VIEW: 7, BYTUG: 7 });
const REST_S = Object.freeze({ BREAK: [35, 95], TALK: [35, 80], LOOK: [6, 16], CHAINS: [14, 30], FETCH: [8, 16], VIEW: [50, 150], BYTUG: [50, 160] }), WHOLE_MIN = Object.freeze({ BREAK: [2, 5.5], TALK: [1.2, 4] });
const GROUPS = Object.freeze({ YELLOW: 'directors', BROWN: 'captains', WHITE: 'safety', GREEN: 'gear' });
const RING_M = Object.freeze([0, 0, 0.65, 0.75, 0.9]), BY_TUG = Object.freeze([[0, -2.6], [0, 2.6], [-3.1, 0.4], [3.1, -0.4]]);

const hash = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const part = (text) => (Math.imul(hash(text) ^ (hash(text) >>> 15), 2246822507) >>> 0) / 2 ** 32;
const within = ([a, b], text) => a + (b - a) * part(text);
const toward = (p, q) => ((Math.atan2(q.r - p.r, q.f - p.f) * 180 / Math.PI) + 360) % 360;
const textOf = (p) => `${p.f.toFixed(1)}/${p.r.toFixed(1)}/${Math.round(p.h)}/${p.by}`;
const placeOfText = (text) => { const [f, r, h, by] = text.split('/'); return { f: Number(f), r: Number(r), h: Number(h), by }; };

const isPastime = (job) => job !== undefined && KINDS[job.kind].lane === 'IDLE';
const isLongEnough = (id, job, f, now) => now - f.since >= within(REST_S[job.kind], `${id} ${f.step} ${f.since}`) * S;
const isRested = (id, job, now) => now - job.since >= within(WHOLE_MIN[job.kind], id) * MIN;

const isParked = (jet) => jet?.state === 'STANDING' && jet.queue === null && !jet.isBelow;
const roleOf = (m) => (m.jacket === 'YELLOW' ? 'DIRECTOR' : 'HANDLER');
const hereOf = (m, now) => M.placeOf({ ...m, role: roleOf(m) }, now);
/** Where everybody else is, or is going to be. */
const takenBy = (deck, except) => M.allOf(deck.teams).filter(([id]) => !except.includes(id)).map(([id, m]) => ({ id, role: m.role, p: deck.crew.people[id]?.goal ?? (m.way ? m.way.at(-1) : m.at) }));
const isFreeAt = (p, taken) => taken.every(o => G.gap(o.p, p) >= apart(o.role, 'HANDLER') + 0.1);

/** Those who talk stand in a ring, each looking at the others. */
function ring(at, n) {
  const m = RING_M[Math.min(n, 4)], turn = at.h + 90;
  return Array.from({ length: n }, (_, i) => { const a = (turn + 360 * i / n) * Math.PI / 180, p = { f: at.f + m * Math.cos(a), r: at.r + m * Math.sin(a) }; return { ...p, h: toward(p, at) }; });
}

/** Round the jet he looks at: its nose, one wing, its tail, the other wing; or its wheels. */
function sidesOf(jet, step) {
  const nose = noseOf(jet), half = TYPES[jet.type].halfWidthM, at = (m, s) => { const p = beside(jet, m, s); return { ...p, h: toward(p, jet) }; };
  const wing = (s) => [at(1, s * (half + 1)), at(-3, s * (half + 1.2)), at(5, s * 3), at(6, s * 2.5)], ends = { nose: [at(nose + 1.4, 0.8), at(nose + 1.2, -1), at(nose, 2.2)], tail: [at(-nose - 1.4, 0.8), at(-nose - 1.4, -0.8), at(-nose, 3)] };
  return ends[step] ?? wing(['wing', 'wheel'].includes(step) ? 1 : -1);
}

const byTug = (at) => BY_TUG.map(([f, r]) => ({ f: at.f + f, r: at.r + r, h: toward({ f: 0, r: 0 }, { f, r }) }));
const near = (list, p) => [...list].sort((a, b) => G.gap(a, p) - G.gap(b, p));
/** The places of a step, for each of them the first that is free; where none is he stays. */
function placesFor(deck, id, job, step, isGround, now) {
  const people = Object.values(job.posts), here = hereOf(deck.crew.people[people[0]], now), jet = deck.jets[job.about], round = jet?.at && sidesOf({ ...jet.at, type: jet.type }, step);
  if (job.kind === 'TALK') return null;
  if (job.kind === 'LOOK' || job.kind === 'CHAINS') return round;
  if (job.kind === 'FETCH') return step === 'pick' ? near(leeOf(deck).filter(p => p.by === 'CART' || p.by === 'WALL'), here).sort((a, b) => (a.by === 'CART' ? 0 : 1) - (b.by === 'CART' ? 0 : 1)) : jet?.at ? near(leeOf(deck).filter(p => p.by === job.about), here) : [];
  if (job.kind === 'BYTUG') { return near(byTug(M.placeOf(deck.teams.tugs[job.about], now)), here); }
  const at = placeOfText(job.about);
  return step === 'shift' ? near(leeOf(deck).filter(p => p.by === at.by && G.gap(p, here) > 0.9 && G.gap(p, here) < 7), { f: here.f + 3 * Math.cos(hash(`${id} ${now}`)), r: here.r + 3 * Math.sin(hash(`${id} ${now}`)) }) : [at];
}

function pastimeGoals(deck, id, job, step, isGround, now) {
  const people = Object.values(job.posts), taken = takenBy(deck, people), standing = standingOn(deck), stay = (x) => { const m = deck.crew.people[x], p = hereOf(m, now); return { f: p.f, r: p.r, h: m.goal?.h ?? 0 }; };
  const isGood = (p) => isGround(p) && isFreeAt(p, taken) && standing.every(o => G.gap(o, p) > 24 || awayFrom(o, p) >= NEED_M.person);
  if (job.kind === 'TALK') {
    const to = placeOfText(job.about), a = hash(`${id} ${now}`), m = step === 'shift' ? AMBLE_M : 0, at = { ...to, f: to.f + m * Math.cos(a), r: to.r + m * Math.sin(a) }, all = ring(at, people.length);
    return Object.fromEntries(people.map((x, i) => [x, isGood(all[i]) ? all[i] : stay(x)]));
  }
  const found = placesFor(deck, id, job, step, isGround, now).find(isGood);
  return Object.fromEntries(people.map(x => [x, found ? { f: found.f, r: found.r, h: found.h } : null])); // no room there: he goes on with what comes next
}

/** He was sent somewhere and has not set out: somebody stands in the way for long. */
function hasNoWay(deck, job, now) {
  const f = job.at.at(-1);
  return FLOWS[f.flow].steps[f.step].act === 'go' && now - f.since >= NO_WAY_MS && Object.values(job.posts).some((id) => { const m = deck.crew.people[id]; return m.goal !== null && !M.isMoving({ ...m, role: roleOf(m) }, now) && G.gap(hereOf(m, now), m.goal) > 1; });
}
function isPastimeOver(deck, use, job, now) {
  const isLeaving = besideLeaving(deck);
  if (hasNoWay(deck, job, now)) return true;
  if (['LOOK', 'CHAINS', 'FETCH'].includes(job.kind) && !isParked(deck.jets[job.about])) return true;
  if (job.kind === 'BYTUG' && (!deck.teams.tugs[job.about] || deck.teams.tugs[job.about].side !== null || deck.teams.tugs[job.about].way !== null && G.gap(deck.teams.tugs[job.about].way.at(-1), deck.crew.people[Object.values(job.posts)[0]].goal ?? deck.teams.tugs[job.about].way.at(-1)) > 6)) return true;
  return Object.values(job.posts).some(id => { const { goal } = deck.crew.people[id]; return goal !== null && (isShut(deck, use, goal) || isLeaving(goal) || G.isInLandingArea(deck.plan, goal)); });
}

/** The jets, the ones whose plane captain he is before all others: so many jets, so many captains, each his own. */
function jetsFor(deck, id, m) {
  const sides = Object.keys(deck.jets).filter(s => isParked(deck.jets[s]) && !Object.values(deck.crew.jobs).some(j => j.about === s));
  return m.jacket === 'BROWN' ? sides.sort((a, b) => hash(`${id} ${b}`) - hash(`${id} ${a}`)).slice(0, 2) : sides;
}

/** What there is of that kind for him now, the best first: near him, near his own, and a little as he likes. */
function offersOf(deck, kind, id, m, now) {
  const here = hereOf(m, now), group = deck.plan.teams.groups[m.cat === null ? GROUPS[m.jacket] : `catapult${m.cat}`], own = { f: group[0], r: group[1] }, taste = `${id} ${Math.floor(now / MIN)}`;
  const all = ['LOOK', 'CHAINS', 'FETCH'].includes(kind) ? jetsFor(deck, id, m).map(s => ({ about: s, p: { ...deck.jets[s].at, first: sidesOf({ ...deck.jets[s].at, type: deck.jets[s].type }, kind === 'LOOK' ? 'nose' : 'wheel') } }))
    : kind === 'BYTUG' ? Object.entries(deck.teams.tugs).filter(([x, t]) => t.side === null && !M.isMoving(t, now) && Object.values(deck.crew.jobs).filter(j => j.about === x).length < 2).map(([x, t]) => ({ about: x, p: { ...M.placeOf(t, now), first: byTug(M.placeOf(t, now)) } }))
      : (kind === 'VIEW' ? edgeOf(deck.plan) : leeOf(deck)).map(p => ({ about: textOf(p), p }));
  return all.map(o => ({ ...o, cost: G.gap(here, o.p) + HIS_OWN * G.gap(own, o.p) + TASTE_M * part(`${taste} ${o.about}`) })).filter(o => G.gap(here, o.p) < FAR_M && (o.about in deck.jets || G.gap(here, o.p) > ELSEWHERE_M)).sort((a, b) => a.cost - b.cost);
}

/** Whether there is room for so many round that place, and nobody else stands about there. */
function hasRoom(kind, p, n, isGood, taken) {
  if (['LOOK', 'CHAINS', 'FETCH', 'BYTUG'].includes(kind)) return p.first.some(isGood);
  return taken.filter(o => o.role !== 'CART' && G.gap(o.p, p) < ROOM_M).length <= (kind === 'BREAK' ? 1 : 0) && (kind === 'TALK' ? ring(p, n).every(isGood) : isGood(p));
}

const isLoose = (id, m, now) => m.job === null && !M.isMoving({ ...m, role: roleOf(m) }, now) && now - m.idleSince >= within(PAUSE_MS, `${id} ${m.idleSince}`);
/** He stands about by himself: somebody may come over and talk to him. */
const mayTalk = (deck, id, m, now) => isLoose(id, m, now) || (['BREAK', 'VIEW', 'BYTUG'].includes(deck.crew.jobs[m.job]?.kind) && !M.isMoving({ ...m, role: roleOf(m) }, now));

/** The kinds there are too few of, the one that is missing most first. */
function wanted(crew, quietMs) {
  const share = quietMs >= QUIET_MS ? SHARE_QUIET : SHARE, all = Object.entries(crew.people).filter(([, m]) => m.job === null || isPastime(crew.jobs[m.job])), has = (kind) => all.filter(([, m]) => crew.jobs[m.job]?.kind === kind).length;
  return Object.keys(share).map(kind => ({ kind, short: share[kind] - 100 * has(kind) / Math.max(1, all.length) })).sort((a, b) => b.short - a.short).map(({ kind }) => kind);
}

function withPastime(deck, { isGround, quietMs, now }) {
  const { crew } = deck, loose = Object.entries(crew.people).filter(([id, m]) => isLoose(id, m, now)).sort(([a, m], [b, o]) => m.idleSince - o.idleSince || hash(a) - hash(b));
  if (!loose.length || Object.values(crew.jobs).some(j => isPastime(j) && j.since === now)) return null;
  const [[id, m]] = loose.slice(Math.floor(now / S) % Math.min(3, loose.length)), here = hereOf(m, now), isReached = reachedOn(deck);
  for (const kind of wanted(crew, quietMs)) {
    const mates = kind !== 'TALK' ? [] : near(Object.entries(crew.people).filter(([x, o]) => x !== id && mayTalk(deck, x, o, now)).map(([x, o]) => ({ id: x, ...hereOf(o, now) })), here).filter(o => G.gap(o, here) < MATE_M).slice(0, 1 + Math.floor(part(`${id} ${now}`) * 2.4)).map(o => o.id);
    if (kind === 'TALK' && !mates.length) continue;
    const people = [id, ...mates], taken = takenBy(deck, people), isGood = (p) => isGround(p) && isReached(p) && isFreeAt(p, taken);
    let tries = 0;
    const offer = offersOf(deck, kind, id, m, now).find(o => tries < TRIES * 4 && (tries += 1) && hasRoom(kind, o.p, people.length, isGood, taken));
    if (!offer) continue;
    const name = `${kind} ${id} ${Math.round(now / S)}`, posts = Object.fromEntries(people.map((x, i) => [`${KINDS[kind].posts[0].id}${i ? i + 1 : ''}`, x])), out = mates.reduce((c, x) => left(c, x, now), crew);
    return { ...out, people: { ...out.people, ...Object.fromEntries(Object.entries(posts).map(([post, x]) => [x, { ...out.people[x], job: name, post }])) },
      jobs: { ...out.jobs, [name]: { kind, about: offer.about, state: 'WORKING', since: now, posts, tools: {}, at: begin(FLOWS, kind, now), isEnding: null } } };
  }
  return null;
}

module.exports = { withPastime, pastimeGoals, isPastimeOver, isLongEnough, isRested, isPastime };
