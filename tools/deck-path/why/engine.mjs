// The deck rules of crc-sync themselves, asked on a frozen deck (scenes.json). build.mjs puts listening points into its copy of them: `globalThis.WHY` hears what they look at. Runs in a worker.
import half from 'virtual:half';
import scenes from 'virtual:scenes';
const plan = require('CRC/src/flight/ship/deck/plans/nimitz.js'), T = require('CRC/src/flight/ship/deck/tows.js'), W = require('CRC/src/flight/ship/deck/way.js'), M = require('CRC/src/flight/ship/deck/movers.js'), G = require('CRC/src/flight/ship/deck/geometry.js');
const { viewOf, roleOf } = require('CRC/src/flight/ship/deck/crew/state.js'), { boardOf } = require('CRC/src/flight/ship/deck/crew/board.js'), { match } = require('CRC/src/flight/ship/deck/crew/match.js'), { KINDS } = require('CRC/src/flight/ship/deck/crew/kinds.js');
const { roadFor } = require('CRC/src/flight/ship/deck/foot-way.js'), { postsAt } = require('CRC/src/flight/ship/deck/crew-room.js'), { arrived } = require('CRC/src/flight/ship/deck/thoughts.js');

const USE = Object.freeze({ isLandingAreaReady: false, isLandingAreaClosed: true, launching: [] }), PLENTY = 3_000_000;
const round = (p) => ({ f: Math.round(p.f * 10) / 10, r: Math.round(p.r * 10) / 10, h: Math.round(p.h ?? 0) });

const decks = scenes.map(({ v, crew, units, now }) => ({ now, deck: { plan, planName: 'x', ...v, crew, teams: viewOf(crew, v.jets), asked: { first: [], again: [], walkAskedAt: null }, landers: 0, units, towed: {}, pumped: [] } }));
const placesOf = ({ deck, now }) => Object.fromEntries(M.allOf(deck.teams).map(([id, m]) => [id, M.placeOf(m, now)]));
const isIdle = (deck, m) => m.job === null || KINDS[deck.crew.jobs[m.job]?.kind]?.lane === 'IDLE';
const waiting = (deck) => Object.keys(deck.jets).filter(s => deck.jets[s].state === 'STANDING' && deck.jets[s].queue !== null);

export function scene(i) {
  const s = decks[i], { deck, now } = s, p = placesOf(s);
  return { title: scenes[i].title, setFor: deck.setFor, jets: Object.entries(deck.jets).filter(([, j]) => j.at && j.state === 'STANDING').map(([side, j]) => ({ side, type: j.type, p: round(j.at), isWaiting: j.queue !== null, isBelow: j.isBelow, goal: j.to && round(j.to) })),
    units: deck.units.map(u => ({ type: 'H60', p: round(u) })), crew: M.allOf(deck.teams).map(([id, m]) => ({ id, role: m.role, jacket: deck.crew.people[id]?.jacket ?? null, p: { f: p[id].f, r: p[id].r }, isFree: isIdle(deck, deck.crew.people[id] ?? deck.crew.tools[id]), bar: deck.crew.tools[id]?.state ?? null })), now };
}

/** Every place it looked at for that jet and why it was not taken, then the first that will do. */
export function places(i, side) {
  const { deck, now } = decks[i], seen = [];
  globalThis.WHY = { place: (to, why) => seen.push({ ...round(to), why }) };
  const found = T.startOf(deck, side, USE, now, { effort: { left: PLENTY } });
  globalThis.WHY = null;
  return { seen, to: found && round(found.to), metres: found && Math.round(W.lengthOf(found.way)), isBelow: deck.jets[side].isBelow };
}

/** The way there as the rules look for it: a crew's curves first, then the search; both, whichever is used. */
export function way(i, side, to) {
  const { deck, now } = decks[i], { q } = T.questionFor(deck, side, USE, now, to), curves = [], cells = [];
  let tried = 0;
  const ask = { ...q, to };
  globalThis.WHY = { curve: (line, isRoom) => { tried += 1; if (curves.length < 140) curves.push({ line: line().filter((_, n) => n % 2 === 0).map(p => [Math.round(p.f * 10) / 10, Math.round(p.r * 10) / 10]), isRoom }); } };
  const plain = W.plainWay(ask);
  const by = new Set();
  globalThis.WHY = { begin: () => { cells.length = 0; }, cell: (p, w) => cells.push(Math.round(p.f * 10) / 10, Math.round(p.r * 10) / 10, w) };
  const full = W.fullWay({ ...ask, by, effort: { left: PLENTY } });
  globalThis.WHY = null;
  const legs = plain.legs ?? full, say = (l) => l && l.map(leg => leg.map(round));
  return { curves, tried, isCurve: Boolean(plain.legs), cells, legs: say(legs), searched: say(full), metres: legs && Math.round(W.lengthOf(legs)), sec: legs && Math.round(W.towedMs(legs) / 1000), stops: legs && legs.length - 1, isTaken: q.others.some(o => G.gap(o, to) < 9), isShut: q.isShut(to), by: [...by].map(o => o.side ?? 'the helicopter') };
}

/** One waiting jet: whether it has a way now, and who alone is in it. */
export function can(i, side) {
  const { deck, now } = decks[i], found = T.startOf(deck, side, USE, now, { effort: { left: 900_000 } });
  if (found) return { side, isOpen: true, to: round(found.to), metres: Math.round(W.lengthOf(found.way)) };
  let by = null;
  for (let n = 0, t = performance.now(); n < 24 && by === null && performance.now() - t < 1500; n += 1) by = T.blockersOf(deck, side, USE);
  return { side, isOpen: false, by: (by ?? []).map(b => b.side ?? (b.lift ? `elevator ${b.lift}` : 'the helicopter')) };
}
export const queue = (i) => waiting(decks[i].deck);

const tugsOf = (deck) => Object.entries(deck.crew.tools).filter(([, t]) => t.what === 'TRACTOR').map(([id]) => id);
/** The order tows are called in: each for the deck as it will be when those before it have gone. */
export function call(i, before) {
  const { deck, now } = decks[i], p = placesOf(decks[i]), after = Object.fromEntries(before.map(b => [b.side, b.to])), free = tugsOf(deck).filter(t => isIdle(deck, deck.crew.tools[t]) && !before.some(b => b.tug === t));
  if (!free.length) return null;
  const far = (s) => Math.min(...free.map(t => G.gap(p[t], deck.jets[s].at))), near = waiting(deck).filter(s => !before.some(b => b.side === s)).sort((a, b) => far(a) - far(b));
  const found = T.startDue(before.length ? arrived(deck, after) : deck, USE, 0, { left: PLENTY }, { not: before.map(b => b.side), near });
  if (!found) return null;
  const type = deck.jets[found.side].type, tug = free.map(t => ({ t, sec: G.gap(p[t], deck.jets[found.side].at) / M.FAST.TUG + (deck.crew.tools[t].state === type ? 0 : 90) })).sort((a, b) => a.sec - b.sec)[0].t;
  return { side: found.side, to: found.to, tug, metres: Math.round(G.gap(p[tug], deck.jets[found.side].at)), nearest: near.slice(0, near.indexOf(found.side)) };
}

/** Every free tractor with the best team for it, and who else could have had each post. */
export function team(i, side) {
  const s = decks[i], { deck, now } = s, need = { id: `T${side}`, kind: 'T', about: side }, board = boardOf(deck, { needs: [need], use: USE, going: [], now, think: () => null, idsOf: () => [] }), k = KINDS.T, p = placesOf(s);
  const people = Object.entries(deck.crew.people).filter(([, m]) => isIdle(deck, m)).map(([id, m]) => ({ id, jacket: m.jacket })), sec = (ms) => Math.round(ms / 1000);
  const tugs = tugsOf(deck).filter(t => isIdle(deck, deck.crew.tools[t])).map((t) => {
    const has = { TRACTOR: t }, own = board.eta(t, need, null), eta = (m, post) => board.eta(m.id, need, post, has), posts = match(k.posts, people, eta);
    const list = posts && k.posts.map(post => ({ post: post.id, id: posts[post.id], sec: sec(eta(people.find(m => m.id === posts[post.id]), post)), others: people.filter(m => post.jackets.includes(m.jacket) && m.id !== posts[post.id]).map(m => ({ id: m.id, sec: sec(eta(m, post)) })).sort((a, b) => a.sec - b.sec).slice(0, 3) }));
    return { id: t, bar: deck.crew.tools[t].state, fits: deck.crew.tools[t].state === deck.jets[side].type, sec: sec(own), metres: Math.round(G.gap(p[t], deck.jets[side].at)), list, ready: posts ? Math.max(sec(own), ...list.map(x => x.sec)) : null };
  }).sort((a, b) => (a.ready ?? 1e9) - (b.ready ?? 1e9));
  return { type: deck.jets[side].type, tugs, spare: tugs.length <= 1, free: people.length };
}

/** How one of them gets to the jet: every cell looked at, soonest first, and the way. */
export function walk(i, side, id, crew) {
  const { deck, now } = decks[i], role = roleOf(deck.crew, id), mover = deck.teams.people[id] ?? deck.teams.tugs[id], jet = deck.jets[side], cells = [];
  const posts = postsAt(deck, { ...jet.at, type: jet.type, side }, { tug: crew.tug, people: crew.people }, now), goal = posts?.[id];
  if (!goal) return { cells, way: null };
  globalThis.WHY = { foot: (p) => cells.push(p.f, p.r) };
  const road = roadFor(deck, mover, goal, USE, now);
  globalThis.WHY = null;
  return { cells, way: road?.way.map(p => [p.f, p.r]) ?? null, waits: road ? Math.round((road.since - now) / 1000) : 0, sec: road ? Math.round(road.long / M.FAST[role]) : null, goal: [goal.f, goal.r], straight: Math.round(G.gap(M.placeOf(mover, now), goal)), metres: road ? Math.round(road.way.slice(1).reduce((s, p, n) => s + G.gap(p, road.way[n]), 0)) : null };
}

export const base = () => ({ half, hull: plan.hull, island: plan.island, landingArea: plan.landingArea, catapults: plan.catapults, elevators: Object.fromEntries(Object.entries(plan.elevators).map(([n, e]) => [n, e.opening])), rack: plan.teams.rack, scenes: scenes.map(s => s.title) });

const ALL = { base, scene, places, way, can, queue, call, team, walk };
if (typeof self !== 'undefined' && typeof document === 'undefined') self.onmessage = ({ data: { n, ask, args } }) => { try { self.postMessage({ n, out: ALL[ask](...args) }); } catch (e) { self.postMessage({ n, error: String(e?.stack ?? e) }); } };
