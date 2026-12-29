/* Jets come up while others roll: two elevators, two jets a ride (ship/deck/{stock,lifts,hangar,layout}.js; ADR 0235). What the human saw in the simulator on 2026-12-29: one
   elevator at work, which waited below deck for one jet, and on deck until that one had reached its place. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { rollingKit } from './helpers/deck-kit.mjs';
import { SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const { gapOf } = require('../src/flight/ship/deck/outline.js');
const { gap, placeAt } = require('../src/flight/ship/deck/geometry.js');
const T = require('../src/flight/ship/deck/tows.js');
const L = require('../src/flight/ship/deck/lifts.js');
const { stockMove } = require('../src/flight/ship/deck/stock.js');
const { keyOf } = require('../src/flight/ship/deck/thoughts.js');

const HANDLER = 'CV_HANDLER', BIG = [...WING, ...['500', '501', '502', '503', '504', '505'].map(side => ({ side, type: 'FA18' })), { side: '110', type: 'F14' }];
const USE = { isLandingAreaClosed: true, isLandingAreaReady: false, launching: [] };
const JET = { type: 'FA18', state: 'STANDING', at: null, to: null, queue: null, since: null, way: null, lift: null, isBelow: false, isLanded: false, isByHand: false, isLeft: false, mark: null };
const below = (i, more = {}) => { const [f, r, h] = plan.hangar.places[i]; return { ...JET, state: 'HANGAR', at: { f, r, h }, ...more }; };
const middleOf = (no) => { const [a, b] = plan.elevators[no].places.map(n => placeAt(plan, n)); return { f: (a.f + b.f) / 2, r: (a.r + b.r) / 2 }; };
const deckWith = (jets, states = {}, more = {}) => ({ plan, setFor: 'LAUNCH', jets, units: [], landers: 0, towed: {}, lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: states[no] ?? 'AT_DECK', since: 0 }])), ...more });
const SIX = Object.fromEntries([0, 1, 2, 13, 14, 15].map(i => [String(400 + i), below(i)]));

test('the next jet comes up with an elevator that is down and has room, two a ride; then with another one', () => {
  const lift = (jets, states, isCrossed) => L.liftToRaise(deckWith(jets, states), USE, isCrossed)?.lift ?? null;
  assert.equal(lift(SIX, {}), '1');
  const one = { ...SIX, 400: below(0, { lift: '1' }) };
  for (const state of ['GOING_DOWN', 'AT_HANGAR']) assert.equal(lift(one, { 1: state }), '1');
  assert.equal(lift({ ...one, 401: below(1, { lift: '1' }) }, { 1: 'AT_HANGAR' }), '3', '1 is full');
  assert.equal(lift(one, { 1: 'GOING_UP' }), '3', '1 has left');
  assert.equal(lift(SIX, {}, no => no === '1'), '3', 'somebody has still to roll over 1');
});

test('an elevator is not lowered while a tow is on it or has still to roll over it', () => {
  const no1 = middleOf('1'), way = [[{ f: no1.f, r: no1.r, h: 180 }, { f: no1.f, r: 0, h: 180 }]], deck = deckWith({ 403: { ...JET, state: 'TOWED', at: way[0][0], to: way[0][1], since: 0, way } });
  const at = (alongM) => T.isCrossed({ ...deck, towed: { 403: { alongM } } }, '1', 0);
  assert.deepEqual([at(0), at(33)], [true, false]);
  assert.equal(T.isCrossed(deck, '3', 0), false);
});

test('one comes up while another is towed; none while a broken one waits to go below, nor for a recovery', () => {
  const way = [[{ f: -140, r: 0, h: 180 }, { f: -140, r: 20, h: 180 }]], towed = { ...JET, state: 'TOWED', at: way[0][0], to: way[0][1], since: 0, way };
  const [kind, { side }] = stockMove(deckWith({ ...SIX, 300: towed }), USE, 0, false);
  assert.equal(kind, 'raise');
  assert.ok(gap(SIX[side].at, middleOf('1')) <= Math.min(...Object.values(SIX).map(j => gap(j.at, middleOf('1')))) + 13, `${side}: the nearest`);
  assert.equal(stockMove(deckWith({ ...SIX, 300: { ...JET, at: { f: 0, r: 0, h: 0 }, isBelow: true } }), USE, 0, false), null);
  assert.equal(stockMove(deckWith(SIX, {}, { setFor: 'RECOVERY' }), USE, 0, false), null);
});

test('one on an elevator that comes up counts as on deck, once: with it the deck is full', () => {
  const [at] = plan.elevators['1'].places.map(n => placeAt(plan, n)), full = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(200 + i), { ...JET, state: 'TOWED', at: { f: 0, r: 0, h: 0 }, to: { f: 0, r: 0, h: 0 } }]));
  const rides = { ...JET, state: 'RIDING', at, lift: '1' };
  assert.equal(stockMove(deckWith({ ...SIX, ...full, 300: rides }, { 1: 'GOING_UP' }), USE, 0, false), null, '20, the four spots kept and the one that comes: full');
});

test('an answer about who comes up holds no longer once one was sent to an elevator', () => {
  const key = (jets) => keyOf('stock', deckWith(jets, { 1: 'GOING_DOWN' }), { use: USE, now: 0, isStill: true });
  assert.notEqual(key(SIX), key({ ...SIX, 400: below(0, { lift: '1' }) }));
});

test('AUTO fills the deck for a launch: several elevators at once, two jets a ride, while others are towed; nobody over a hole or near another', async () => {
  const k = rollingKit({ sides: BIG.map(j => j.side), airWing: BIG }).start(), seen = { lifts: 0, ride: 0, both: false, over: new Set(), near: Infinity };
  const isDone = () => { const { jets, lifts, isRespotDue } = k.values(); return !isRespotDue && Object.values(jets).every(j => j.queue === null && !['TOWED', 'RIDING'].includes(j.state) && j.lift === null) && Object.values(lifts).every(l => l.state === 'AT_DECK'); };
  const run = async (minutes, look = () => {}) => { let s = 0, still = 0; for (; s < minutes * 60 && still < 45; s += 1) { await k.sec(1); look(); still = isDone() ? still + 1 : 0; } return (s - still) / 60; };
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'RESPOT BOTH');
  await run(30);
  const count = () => Object.values(k.values().jets).filter(j => j.state === 'STANDING').length, before = count();
  k.type(HANDLER, SHIP, 'DECK AUTO');
  k.type(HANDLER, SHIP, 'RESPOT LAUNCH');
  const took = await run(30, () => {
    const { jets, lifts } = k.values(), away = Object.keys(lifts).filter(no => lifts[no].state !== 'AT_DECK'), coming = Object.values(jets).filter(j => j.lift !== null && !j.isBelow);
    const up = Object.keys(jets).filter(s => ['STANDING', 'TOWED'].includes(jets[s].state)).map(s => ({ ...k.at(s), side: s, type: jets[s].type })), towed = up.filter(a => jets[a.side].state === 'TOWED');
    seen.lifts = Math.max(seen.lifts, away.length);
    seen.ride = Math.max(seen.ride, ...away.map(no => coming.filter(j => j.lift === no).length));
    seen.both ||= towed.length > 0 && coming.length > 0;
    for (const a of towed) {
      for (const no of away) if (gap(a, middleOf(no)) < 14) seen.over.add(`${a.side} over ${no}`);
      for (const b of up) if (a !== b && gap(a, b) < 21) seen.near = Math.min(seen.near, gapOf(a, b));
    }
  });
  assert.ok(count() > before, `${before} -> ${count()}`);
  assert.deepEqual([seen.lifts, seen.ride, seen.both, [...seen.over]], [3, 2, true, []]);
  assert.ok(seen.near > 0.5, `${seen.near} m`);
  assert.ok(took < 13, `${took} minutes`);
  assert.equal(isDone(), true);
});
