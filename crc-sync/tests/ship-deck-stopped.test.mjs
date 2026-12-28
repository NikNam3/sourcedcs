/* A jet whose tow was broken off, and the tows of the others (seen on 2026-12-28: they went through it, and it was the last in line to be fetched). The real
   store, measuring, orders and hook client over a fake DCS and a fake hook. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { SHIP } from './helpers/ship-steer.mjs';
import { rollingKit } from './helpers/deck-kit.mjs';

const require = createRequire(import.meta.url);
const { isTouching } = require('../src/flight/ship/deck/way-room.js');
const W = require('../src/flight/ship/deck/way.js');
const { gap } = require('../src/flight/ship/deck/geometry.js');

const HANDLER = 'CV_HANDLER';
const TANKER = { type: 'S-3B Tanker' };

/** Who is towed into whom now, by what DCS shows: nearer than it is parked beside it at either end of its way. */
function touching(k) {
  const up = k.sides.filter(s => ['STANDING', 'TOWED'].includes(k.side(s).state)).map(s => ({ ...k.at(s), side: s, type: k.side(s).type, isTowed: k.side(s).state === 'TOWED' }));
  const isInto = (a, b) => !a.isTowed || isTouching(a, b, [W.along(k.side(a.side).way, 0), k.side(a.side).to]);
  return up.flatMap((a, i) => up.slice(0, i).filter(b => (a.isTowed || b.isTowed) && isInto(a, b) && isInto(b, a)).map(b => `${a.side} ${b.side}`));
}
/** Whether the rest of that one's way leads over where the other is now. */
function isComingBy(k, side, other) {
  const { alongM } = k.decks.towedOf(SHIP)[side] ?? {}, jet = k.side(side);
  if (jet.state !== 'TOWED' || alongM === undefined) return false;
  return Array.from({ length: 60 }, (_, i) => alongM + 20 + 2 * i).some(m => m < W.lengthOf(jet.way) && gap(W.along(jet.way, m), k.at(other)) < 4);
}
const waiting = (k) => k.sides.filter(s => k.side(s).queue !== null || k.side(s).state === 'TOWED');

test('nobody is towed through one whose tow was broken off on the way of others, and it is fetched soon', async () => {
  const k = rollingKit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'RESPOT RECOVERY');
  const met = new Set();
  let stopped = null, at = null, fetchedAfter = null, s = 0;
  await k.min(22, () => {
    s += 1;
    for (const pair of touching(k)) met.add(pair);
    if (stopped === null) {
      const side = k.sides.find(x => k.side(x).state === 'TOWED' && Math.abs(k.at(x).f) < 100 && k.sides.some(o => o !== x && isComingBy(k, o, x)));
      if (side) {
        k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'halt', args: { side } });
        [stopped, at] = [side, s];
      }
    } else if (fetchedAfter === null && k.side(stopped).state === 'TOWED') fetchedAfter = s - at;
  });
  assert.ok(stopped !== null, 'one was stopped in the middle');
  assert.deepEqual([...met], []);
  assert.ok(fetchedAfter !== null && fetchedAfter < 60, `fetched after ${fetchedAfter} s`);
  assert.deepEqual(waiting(k), []);
});

test('an aircraft that stands on deck stops no tow, though the ship sails and DCS looks at the two at different moments', async () => {
  const k = rollingKit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  let n = 0;
  k.onSecondMore = () => { n += 1; k.putLate(71, [-11, 0], [0.66, 1.02, 0.78, 1.11][n % 4], TANKER); };
  await k.sec(5);
  k.type(HANDLER, SHIP, 'TOW 403 BS1');
  let held = 0;
  await k.min(4, () => { if (k.decks.towedOf(SHIP)['403']?.isHeld) held += 1; });
  assert.equal(k.side('403').state, 'STANDING');
  assert.equal(held, 0);
});

test('nose to nose with one that will not move, a tow is broken off after two minutes, keeps its place to go to, and gets there when he has gone', async () => {
  const k = rollingKit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'TOW 403 BS1');
  await k.sec(20);
  const { way, to } = k.side('403'), p = W.along(way, k.decks.towedOf(SHIP)['403'].alongM + 16);
  for (const [i, r] of [-24, -12, 0, 12, 24].entries()) k.pilots.set(71 + i, [p.f, p.r + r]); // from side to side: there is no way round
  await k.min(2.5);
  assert.deepEqual([k.side('403').state, k.side('403').to], ['STANDING', to]);
  for (const i of [0, 1, 2, 3, 4]) { k.pilots.delete(71 + i); k.gone(71 + i); }
  await k.min(5);
  assert.deepEqual([k.side('403').state, k.side('403').at], ['STANDING', to]);
});

test('a tow under way finds its way round a jet that has come to stand on it, and never goes through it', async () => {
  const k = rollingKit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'RESPOT RECOVERY');
  const toGo = (side) => (k.side(side).state === 'TOWED' && k.decks.towedOf(SHIP)[side] ? W.lengthOf(k.side(side).way) - k.decks.towedOf(SHIP)[side].alongM : 0);
  let goer, other;
  for (let i = 0; i < 300 && !other; i += 1) {
    await k.sec(1);
    goer = k.sides.find(s => toGo(s) > 90);
    other = goer && k.sides.find(s => s !== goer && toGo(s) > 0);
  }
  const { way, to } = k.side(goer), p = W.along(way, k.decks.towedOf(SHIP)[goer].alongM + 40);
  k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'arrive', args: { side: other, at: { f: p.f, r: p.r, h: 90 } } });
  await k.sec(1);
  const met = new Set();
  await k.min(8, () => { for (const pair of touching(k)) met.add(pair); });
  assert.deepEqual([...met], []);
  assert.deepEqual([k.side(goer).state, k.side(goer).at], ['STANDING', to]);
});

test('beside one left between the parking places nobody is parked into it, and no way leads through it; one HANDLER put there is where he wants it', () => {
  const plan = require('../src/flight/ship/deck/plans/nimitz.js'), R = require('../src/flight/ship/deck/room.js'), { startDue } = require('../src/flight/ship/deck/tows.js');
  const jet = (at, more = {}) => ({ type: 'FA18', state: 'STANDING', at, to: null, queue: null, isBelow: false, isByHand: false, isLanded: false, mark: null, since: null, ...more });
  const spot = (name) => { const [f, r, h] = plan.places[name] ?? plan.spots[name]; return { f, r, h }; };
  const left = { f: 78.3, r: 6.7, h: 2 }, deck = (more) => ({ plan, setFor: 'RECOVERY', units: [], towed: {}, lost: [], lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: 'AT_DECK' }])), jets: more });
  const free = { isLandingAreaReady: false, isLandingAreaClosed: true, launching: [] };
  const goer = jet(spot('5'), { to: spot('BS6'), queue: 1, isByHand: true });
  assert.ok(gap(left, spot('BS6')) > R.APART_M, 'by their middles there is room');
  const stuck = deck({ 310: goer, 314: jet(left, { queue: 9 }) });
  assert.deepEqual(R.standingAt(stuck, spot('BS6'), '310').map(o => o.side), ['314']);
  assert.ok(Array.from({ length: 20 }, (_, n) => startDue(stuck, free, n * 1000)).every(due => due?.side !== '310'));
  assert.deepEqual(R.standingAt(deck({ 310: goer, 314: jet(left, { isByHand: true }) }), spot('BS6'), '310'), []);
});

test('one stopped askew on an elevator is not taken below from there: it is towed to its place on it first', () => {
  const plan = require('../src/flight/ship/deck/plans/nimitz.js'), { liftFor } = require('../src/flight/ship/deck/tows.js');
  const use = { isLandingAreaReady: false, isLandingAreaClosed: true, launching: [] }, at = { f: -92.2, r: 26.4, h: 335 };
  const deck = { plan, setFor: 'BOTH', units: [], towed: {}, lost: [], lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: 'AT_DECK' }])),
    jets: { 204: { type: 'FA18', state: 'STANDING', at, to: null, queue: 1, isBelow: true, isByHand: false, isLanded: false } } };
  assert.ok(gap(liftFor(deck, '204', use), at) > 1);
});
