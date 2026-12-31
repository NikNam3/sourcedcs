'use strict';

// The kinds of jobs on a flight deck: who and what each takes, how long it is, and how soon it has to begin. Pure data; times are ours. A kind's `id` is its flow's (flows.js).
//   later    its people come first and wait there: the first vehicle that is free comes to them (schedule.js)
//   rank     the priority the human gave each job (2026-12-31), 1 first; what a higher one waits for has that one's; of two alike the one that has to begin first (schedule.js). A tow counts 5 once the jet is on the bar
//   lane     NOW: at once, those who stand by may be taken · PLANNED: when somebody is free · IDLE: what people do while nobody needs them (pastimes.js): whoever is in one counts as free
//   posts    [{ id, jackets }]   the jackets that may stand there, the best first · tools [what]. A tractor's driver is part of it
//   workMs   what it takes, without the way there · dueMs   so long after it was asked for it has to be done, where nothing that flies sets a time
//   more     so many others come along where they are free, posts `id`2, `id`3 …: a pilot is led from one to the next
//   mostMs   it is broken off after so long, null: its flow alone ends it · safe   the flow that comes first when it is broken off at work, AWAY only while they have a bar in their hands
//   isStandby   its people wait: a job of the lane NOW may have them · isFixed   they are nobody else's until its flow ends
//   least    so few it takes to go on when one is called away
//   names    whom a flow means with words like `all walkers`

const M = 60_000;
const YELLOW = ['YELLOW'], BROWN = ['BROWN', 'GREEN'], HANDS = ['GREEN', 'WHITE', 'BROWN'], WATCH = ['WHITE', 'GREEN', 'BROWN'];
const ANYBODY = ['YELLOW', 'BROWN', 'WHITE', 'GREEN'];
const post = (id, jackets) => ({ id, jackets });
const many = (id, n, jackets) => Array.from({ length: n }, (_, i) => post(`${id}${i + 1}`, jackets));

const CHOCK_MEN = Object.freeze({ 'first chock man': ['chocks1'], 'both chock men': ['chocks1', 'chocks2'] }); // the first does the bar

const KINDS = Object.freeze({
  CRASH: { mostMs: 16 * M, lane: 'NOW', rank: 1, posts: many('crash', 4, HANDS), tools: [], workMs: 3 * M, dueMs: 0, names: { 'crash crew': ['crash1', 'crash2', 'crash3', 'crash4'] } },
  R: { mostMs: null, lane: 'NOW', rank: 2, isFixed: true, posts: [post('watch', YELLOW), post('hook1', ['GREEN', 'BROWN']), post('hook2', ['GREEN', 'BROWN']), post('lso1', ['WHITE']), post('lso2', ['WHITE'])], tools: [], workMs: 20 * M, dueMs: 0,
    names: { 'both hook runners': ['hook1', 'hook2'] } },
  S: { mostMs: null, lane: 'NOW', rank: 2, isFixed: true, isOwnCrew: true, posts: [post('shooter', YELLOW), post('director', YELLOW), ...many('white', 2, ['WHITE']), ...many('green', 2, ['GREEN'])], tools: [], workMs: 20 * M, dueMs: 0,
    names: { 'all six': ['shooter', 'director', 'white1', 'white2', 'green1', 'green2'], 'crew of the catapult': ['shooter', 'director', 'white1', 'white2', 'green1', 'green2'] } },
  G: { mostMs: 25 * M, lane: 'NOW', rank: 3, posts: [post('director1', YELLOW)], more: { most: 3, jackets: YELLOW, id: 'director' }, tools: [], workMs: 3 * M, dueMs: 0, names: { 'this director': ['director1'], 'this director and the next': ['director1'] } },
  HOT: { mostMs: null, safe: 'AWAY', lane: 'NOW', rank: 4, isStandby: true, posts: many('chocks', 2, HANDS), tools: ['TRACTOR'], workMs: 20 * M, dueMs: 0, names: { tractor: ['TRACTOR'], ...CHOCK_MEN } },
  V: { mostMs: 14 * M, lane: 'NOW', rank: 4, posts: [post('captain', BROWN), post('chocks', HANDS)], tools: [], workMs: 4 * M, dueMs: 0, names: { 'plane captain': ['captain'], 'chock man': ['chocks'], 'plane captain and chock man': ['captain', 'chocks'] } },
  N: { mostMs: 14 * M, safe: 'AWAY', lane: 'NOW', rank: 4, posts: [post('captain', BROWN), ...many('chocks', 2, HANDS)], tools: [], workMs: 6 * M, dueMs: 1 * M, names: { 'plane captain': ['captain'], ...CHOCK_MEN } },
  ELEV: { mostMs: 10 * M, lane: 'PLANNED', rank: 5, posts: [post('director', YELLOW), post('operator', HANDS)], tools: [], workMs: 2 * M, dueMs: 3 * M, names: { 'director and operator': ['director', 'operator'] } },
  T: { mostMs: 20 * M, safe: 'SAFE', lane: 'PLANNED', rank: 6, later: true, posts: [post('director', YELLOW), ...many('chocks', 2, HANDS)], tools: ['TRACTOR'], workMs: 4 * M, dueMs: 15 * M,
    names: { tractor: ['TRACTOR'], 'all walkers': ['chocks1', 'chocks2', 'director'], ...CHOCK_MEN } },
  PUT: { mostMs: 5 * M, safe: 'AWAY', lane: 'PLANNED', rank: 6, posts: many('chocks', 2, HANDS), tools: [], workMs: 2 * M, dueMs: 15 * M, names: CHOCK_MEN },
  WATCH: { mostMs: 10 * M, lane: 'PLANNED', rank: 5, posts: many('watcher', 2, WATCH), tools: [], workMs: 3 * M, dueMs: 5 * M, names: { 'both watchers': ['watcher1', 'watcher2'] } },
  U: { mostMs: 10 * M, safe: 'HOSE', lane: 'PLANNED', rank: 7, posts: [post('hose', HANDS), post('port', HANDS)], tools: ['HOSE'], workMs: 4 * M, dueMs: 15 * M, names: { 'hose man': ['hose'] } },
  L: { mostMs: 12 * M, lane: 'PLANNED', rank: 7, posts: many('loader', 2, HANDS), tools: ['CART'], workMs: 5 * M, dueMs: 20 * M, names: { cart: ['CART'], 'both loaders': ['loader1', 'loader2'] } },
  ...Object.fromEntries(['BREAK', 'TALK', 'LOOK', 'CHAINS', 'FETCH', 'VIEW', 'BYTUG'].map(id => [id, { mostMs: 12 * M, lane: 'IDLE', least: id === 'TALK' ? 2 : 1, posts: [post('mate', ANYBODY)], tools: [], workMs: 0, dueMs: 0, names: {} }])),
  FOD: { mostMs: 15 * M, lane: 'PLANNED', rank: 8, posts: [...many('line', 4, YELLOW), ...many('row', 12, HANDS)], more: { most: 24, jackets: HANDS, id: 'walker' }, tools: [], workMs: 7 * M, dueMs: 20 * M, names: {} },
});

/** The posts, or tools, a flow means; `everybody` all of them. */
/** Those of a job a step names; everybody is all of them, also those who only came along. */
const whoOf = (job, name) => (name === 'everybody' ? Object.values(job.posts) : whoIs(job.kind, name)?.map(p => job.posts[p] ?? job.tools[p]) ?? []);
const whoIs = (kind, name) => (name === 'everybody' ? KINDS[kind].posts.map(p => p.id) : KINDS[kind].names[name] ?? null);

module.exports = { KINDS, whoIs, whoOf };
