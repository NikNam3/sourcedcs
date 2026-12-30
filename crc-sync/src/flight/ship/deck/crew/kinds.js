'use strict';

// The kinds of jobs on a flight deck: who and what each takes, how long it is, and how soon it has to begin. Pure data; times are ours. A kind's `id` is its flow's (flows.js).
//   lane     NOW: before everything else, by `rank` · PLANNED: by the time it has to begin at the latest (schedule.js)
//   posts    [{ id, jackets }]   the jackets that may stand there, the best first · tools [what]
//   workMs   what it takes, without the way there · dueMs   so long after it was asked for it has to be done, where nothing that flies sets a time
//   isStandby   its people wait: a job of the lane NOW may have them · isFixed   they are nobody else's until its flow ends
//   names    whom a flow means with words like `all walkers`

const M = 60_000;
const YELLOW = ['YELLOW'], BROWN = ['BROWN', 'GREEN'], HANDS = ['GREEN', 'WHITE', 'BROWN'], WATCH = ['WHITE', 'GREEN', 'BROWN'];
const post = (id, jackets) => ({ id, jackets });
const many = (id, n, jackets) => Array.from({ length: n }, (_, i) => post(`${id}${i + 1}`, jackets));

const KINDS = Object.freeze({
  CRASH: { lane: 'NOW', rank: 0, posts: many('crash', 4, HANDS), tools: [], workMs: 3 * M, dueMs: 0, names: { 'crash crew': ['crash1', 'crash2', 'crash3', 'crash4'] } },
  R: { lane: 'NOW', rank: 1, isFixed: true, posts: [post('watch', YELLOW), post('hook1', ['GREEN', 'BROWN']), post('hook2', ['GREEN', 'BROWN']), post('lso1', ['WHITE']), post('lso2', ['WHITE'])], tools: [], workMs: 20 * M, dueMs: 0,
    names: { 'both hook runners': ['hook1', 'hook2'] } },
  S: { lane: 'NOW', rank: 1, isFixed: true, isOwnCrew: true, posts: [post('shooter', YELLOW), post('director', YELLOW), ...many('white', 2, ['WHITE']), ...many('green', 2, ['GREEN'])], tools: [], workMs: 20 * M, dueMs: 0,
    names: { 'all six': ['shooter', 'director', 'white1', 'white2', 'green1', 'green2'], 'crew of the catapult': ['shooter', 'director', 'white1', 'white2', 'green1', 'green2'] } },
  G: { lane: 'NOW', rank: 2, posts: [post('director1', YELLOW), post('director2', YELLOW)], tools: [], workMs: 3 * M, dueMs: 0, names: { 'this director': ['director1'], 'this director and the next': ['director1', 'director2'] } },
  HOT: { lane: 'NOW', rank: 3, isStandby: true, posts: [post('driver', HANDS), ...many('chocks', 2, HANDS)], tools: ['TRACTOR'], workMs: 20 * M, dueMs: 0, names: { tractor: ['TRACTOR'], 'both chock men': ['chocks1', 'chocks2'], 'bar man': ['chocks1'] } },
  V: { lane: 'NOW', rank: 4, posts: [post('captain', BROWN), post('chocks', HANDS)], tools: [], workMs: 4 * M, dueMs: 0, names: { 'plane captain': ['captain'], 'chock man': ['chocks'], 'plane captain and chock man': ['captain', 'chocks'] } },
  N: { lane: 'NOW', rank: 5, posts: [post('captain', BROWN), post('chocks', HANDS)], tools: [], workMs: 6 * M, dueMs: 1 * M, names: { 'plane captain': ['captain'], 'chock man': ['chocks'] } },
  ELEV: { lane: 'PLANNED', posts: [post('director', YELLOW), post('operator', HANDS)], tools: [], workMs: 2 * M, dueMs: 3 * M, names: { 'director and operator': ['director', 'operator'] } },
  T: { lane: 'PLANNED', posts: [post('driver', HANDS), post('bar', HANDS), post('chocks', HANDS), post('director', YELLOW)], tools: ['TRACTOR'], workMs: 4 * M, dueMs: 15 * M,
    names: { tractor: ['TRACTOR'], 'all walkers': ['bar', 'chocks', 'director'], 'bar man': ['bar'], 'chock man': ['chocks'] } },
  WATCH: { lane: 'PLANNED', posts: many('watcher', 2, WATCH), tools: [], workMs: 3 * M, dueMs: 5 * M, names: { 'both watchers': ['watcher1', 'watcher2'] } },
  U: { lane: 'PLANNED', posts: [post('hose', HANDS), post('port', HANDS)], tools: ['HOSE'], workMs: 4 * M, dueMs: 15 * M, names: { 'hose man': ['hose'] } },
  L: { lane: 'PLANNED', posts: many('loader', 2, HANDS), tools: ['CART'], workMs: 5 * M, dueMs: 20 * M, names: { cart: ['CART'], 'both loaders': ['loader1', 'loader2'] } },
  FOD: { lane: 'PLANNED', posts: [...many('line', 4, YELLOW), ...many('row', 12, HANDS)], tools: [], workMs: 7 * M, dueMs: 20 * M, names: {} },
});

/** The posts, or tools, a flow means; `everybody` all of them. */
const whoIs = (kind, name) => (name === 'everybody' ? KINDS[kind].posts.map(p => p.id) : KINDS[kind].names[name] ?? null);

module.exports = { KINDS, whoIs };
