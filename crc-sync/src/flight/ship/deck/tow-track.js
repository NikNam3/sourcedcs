'use strict';

// How the team of a tow goes along with it (docs/adr/0237), worked out once for its whole way: each metre of it, one step for each of them. Pure.
//   trackOf(deck, side, job)      [{ id: { f, r } }, …] for each metre of the jet's way, from where they stand (`at` of each in the fact)
//   crewAt(deck, side, job, m)    { id: { f, r } } after m metres
// The tug turns on its bar no faster than it can drive; the others walk to their place beside the jet, round it and round what stands there, never under a wing while there is room beside it.

const G = require('./geometry.js');
const W = require('./way.js');
const C = require('./crew-near.js');
const { eachNear, joined, openFor } = require('./foot-grid.js');

const STEP_M = 1, WALK_M = 1.35, DRIVE_M = 1.6; // for each metre of the tow, which rolls at 2 m/s
const TURNS = Object.freeze([0, 20, -20, 40, -40, 60, -60, 80, -80, 105, -105, 130, -130, 180]);
const BAR_DEG = 12, FAR_M = 26, LAST_M = 14, SOON_M = Object.freeze([1, 2.5, 4, 6]);
const MADE = new WeakMap(); // the way's legs -> its track; the same for as long as the way is

/** A step towards `goal`: straight on, else round what is there; with no room anywhere, to where most is. */
function stepTo(p, goal, long, roomAt) {
  const far = G.gap(p, goal), a = Math.atan2(goal.r - p.r, goal.f - p.f), by = Math.min(far, long);
  if (far < 0.05 && roomAt(p) >= 0) return p;
  let best = { p, m: roomAt(p) };
  for (const deg of TURNS) {
    const x = a + deg * Math.PI / 180, q = { f: p.f + by * Math.cos(x), r: p.r + by * Math.sin(x) }, m = roomAt(q);
    if (m >= 0) return best.m >= 0 && Math.abs(deg) > 105 ? p : q;
    if (m > best.m) best = { p: q, m };
  }
  if (best.m >= 0) return best.p;
  for (let deg = 0; deg < 360; deg += 30) { const q = { f: p.f + long * Math.cos(deg * Math.PI / 180), r: p.r + long * Math.sin(deg * Math.PI / 180) }, m = roomAt(q); if (m > best.m) best = { p: q, m }; }
  return best.p;
}

/** p => whether one can walk away from there once the jet stands at its end: nobody is shut in between parked jets. */
function exitsFrom(deck, side, end) {
  const home = Object.values(deck.teams.people)[0].home, { [side]: _, ...jets } = deck.jets, blocked = openFor({ ...deck, jets }, C.NEED_M.person, 0.5, [end]);
  let start = null;
  eachNear(home, 3, (i) => { if (!blocked[i]) start ??= i; });
  const seen = start === null ? null : joined(blocked, start);
  return (p) => { let is = seen === null; if (!is) eachNear(p, 0.9, (i) => { is ||= seen[i] === 2; }); return is; };
}

/** The tows that are held, where they stand. */
const heldOn = (deck) => Object.entries(deck.jets).filter(([s, j]) => j.state === 'TOWED' && deck.towed[s]?.isHeld).map(([s, j]) => ({ ...W.along(W.wayOf(j), deck.towed[s].alongM), type: j.type, side: s }));

function make(deck, side, job) {
  const jet = deck.jets[side], way = W.wayOf(jet), long = W.lengthOf(way), all = { ...deck.teams.tugs, ...deck.teams.carts, ...deck.teams.people }, others = [...C.standingOn(deck), ...heldOn(deck)].filter(o => o.side !== side);
  const about = Object.entries(all).filter(([id, m]) => m.way === null && ![job.tug, ...job.people].includes(id) && deck.teams.jobs[m.side]?.state !== 'TOWING').map(([, m]) => m);
  const end = { ...W.along(way, long), type: jet.type, side }, away = exitsFrom(deck, side, end);
  const out = [Object.fromEntries([job.tug, ...job.people].map(id => [id, all[id].at]))];
  let deg = C.barAngle(jet.at, jet.type, all[job.tug].at);
  for (let m = STEP_M; m < long + STEP_M; m += STEP_M) {
    const here = { ...W.along(way, Math.min(long, m)), type: jet.type, side }, soon = SOON_M.map(x => ({ ...W.along(way, Math.min(long, m + x)), type: jet.type })), last = out.at(-1), near = others.filter(o => G.gap(o, here) < FAR_M), by = about.filter(o => G.gap(o.at, here) < FAR_M);
    const want = C.tugAngle(deck, here, near, deg);
    deg += Math.max(-BAR_DEG, Math.min(BAR_DEG, want - deg));
    const ideal = C.onBar(here, deg), old = last[job.tug], k = Math.min(1, DRIVE_M / Math.max(0.01, G.gap(old, ideal))), tug = { f: old.f + (ideal.f - old.f) * k, r: old.r + (ideal.r - old.r) * k };
    const now = { [job.tug]: tug }, met = [{ p: tug, m: C.apart('TUG', 'HANDLER') - 0.4 }, ...by.map(o => ({ p: o.at, m: C.apart(o.role, 'HANDLER') }))];
    job.people.forEach((id, i) => {
      const roomFor = (its) => (p) => Math.min(C.roomOnDeck(deck, p), ...[...its, ...near].map(o => C.awayFrom(o, p) - C.NEED_M.person), ...met.map(o => G.gap(o.p, p) - o.m)), isGood = roomFor(long - m < LAST_M ? [here, ...soon, end] : [here, ...soon]), posts = C.postsOf(here, i, last[id]);
      const isLast = long - m < LAST_M, post = posts.find(p => isGood(p) >= 0 && (!isLast || away(p))) ?? posts.find(away) ?? posts[0];
      now[id] = stepTo(last[id], post, WALK_M, isGood); // out of the way before the jet is there
      met.push({ p: now[id], m: C.apart('HANDLER', 'HANDLER') });
    });
    out.push(now);
  }
  return out;
}

function trackOf(deck, side, job) {
  const legs = deck.jets[side].way ?? deck.jets[side].to, its = MADE.get(legs);
  if (its?.at === deck.teams.people[job.people[0]].at) return its.track;
  const track = make(deck, side, job);
  MADE.set(legs, { at: deck.teams.people[job.people[0]].at, track });
  return track;
}

function crewAt(deck, side, job, m) {
  const track = trackOf(deck, side, job), i = Math.min(track.length - 1, Math.floor(m / STEP_M)), a = track[i], b = track[Math.min(track.length - 1, i + 1)], k = Math.min(1, m / STEP_M - i);
  return Object.fromEntries(Object.keys(a).map(id => [id, { f: a[id].f + (b[id].f - a[id].f) * k, r: a[id].r + (b[id].r - a[id].r) * k }]));
}

module.exports = { trackOf, crewAt };
