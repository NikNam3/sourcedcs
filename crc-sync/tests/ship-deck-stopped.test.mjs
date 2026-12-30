/* A jet whose tow was broken off, and the tows of the others (seen on 2026-12-28: they went through it, and it was the last in line to be fetched). The real
   store, measuring, orders and hook client over a fake DCS and a fake hook. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { SHIP } from './helpers/ship-steer.mjs';
import { rollingKit } from './helpers/deck-kit.mjs';

const require = createRequire(import.meta.url);
const { gapOf } = require('../src/flight/ship/deck/outline.js');
const W = require('../src/flight/ship/deck/way.js');
const { gap } = require('../src/flight/ship/deck/geometry.js');

const HANDLER = 'CV_HANDLER';
const TANKER = { type: 'S-3B Tanker' };

/** Who is nearer than half a metre to whom now, by what DCS shows and their true outlines. */
function touching(k) {
  const up = k.sides.filter(s => ['STANDING', 'TOWED'].includes(k.side(s).state)).map(s => ({ ...k.at(s), side: s, type: k.side(s).type }));
  return up.flatMap((a, i) => up.slice(0, i).filter(b => gapOf(a, b) < 0.5).map(b => `${a.side} ${b.side}`));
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
  assert.ok(fetchedAfter !== null && fetchedAfter < 150, `fetched after ${fetchedAfter} s`);
  assert.deepEqual(waiting(k), []);
});

test('an aircraft that stands on deck stops no tow, though the ship sails and DCS looks at the two at different moments', async () => {
  const k = rollingKit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  let n = 0;
  k.onSecondMore = () => { n += 1; k.putLate(71, [-11, 0], [0.66, 1.02, 0.78, 1.11][n % 4], TANKER); };
  await k.sec(5);
  k.type(HANDLER, SHIP, 'TOW 405 BS1');
  let held = 0;
  await k.min(4, () => { if (k.decks.towedOf(SHIP)['405']?.isHeld) held += 1; });
  assert.equal(k.side('405').state, 'STANDING');
  assert.equal(held, 0);
});

test('nose to nose with one that will not move, a tow is broken off after two minutes, keeps its place to go to, and gets there when he has gone', async () => {
  const k = rollingKit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'TOW 405 BS1');
  await k.sec(20);
  const { way, to } = k.side('405'), p = W.along(way, k.decks.towedOf(SHIP)['405'].alongM + 16);
  for (const [i, r] of [-36, -24, -12, 0, 12, 24, 36].entries()) k.pilots.set(71 + i, [p.f, p.r + r]); // from side to side: there is no way round
  await k.min(2.5);
  assert.deepEqual([k.side('405').state, k.side('405').to], ['STANDING', to]);
  for (const i of [0, 1, 2, 3, 4, 5, 6]) { k.pilots.delete(71 + i); k.gone(71 + i); }
  await k.min(5);
  assert.deepEqual([k.side('405').state, k.side('405').at], ['STANDING', to]);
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
  const { way, to } = k.side(goer), from = k.decks.towedOf(SHIP)[goer].alongM, stands = k.sides.filter(s => ![goer, other].includes(s) && k.side(s).state === 'STANDING').map(s => ({ ...k.side(s).at, type: k.side(s).type }));
  const p = Array.from({ length: 20 }, (_, i) => W.along(way, from + 30 + 2 * i)).find(q => stands.every(o => gapOf(o, { f: q.f, r: q.r, h: 90, type: k.side(other).type }) > 1.5));
  k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'arrive', args: { side: other, at: { f: p.f, r: p.r, h: 90 } } });
  await k.sec(1);
  const met = new Set();
  await k.min(8, () => { for (const pair of touching(k)) met.add(pair); });
  assert.deepEqual([...met], []);
  assert.deepEqual([k.side(goer).state, k.side(goer).queue], ['STANDING', null]); // parked; its first place, or the best one it could reach when it was fetched again
});

test('beside one left between the parking places nobody is parked into it, and no way leads through it; one HANDLER put there is where he wants it', () => {
  const plan = require('../src/flight/ship/deck/plans/nimitz.js'), R = require('../src/flight/ship/deck/room.js'), { startDue } = require('../src/flight/ship/deck/tows.js');
  const jet = (at, more = {}) => ({ type: 'FA18', state: 'STANDING', at, to: null, queue: null, isBelow: false, isByHand: false, isLanded: false, mark: null, since: null, ...more });
  const spot = (name) => { const [f, r, h] = plan.places[name] ?? plan.spots[name]; return { f, r, h }; };
  const left = { f: 77.6, r: 7.5, h: 2 }, deck = (more) => ({ plan, setFor: 'RECOVERY', units: [], towed: {}, lost: [], lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: 'AT_DECK' }])), jets: more });
  const free = { isLandingAreaReady: false, isLandingAreaClosed: true, launching: [] };
  const goer = jet(spot('5'), { to: spot('BS6'), queue: 1, isByHand: true });
  assert.ok(gap(left, spot('BS6')) > R.APART_M, 'by their middles there is room');
  const stuck = deck({ 310: goer, 314: jet(left, { queue: 9 }) });
  assert.deepEqual(R.standingAt(stuck, spot('BS6'), '310').map(o => o.side), ['314']);
  assert.ok(Array.from({ length: 20 }, (_, n) => startDue(stuck, free, n * 1000)).every(due => due?.side !== '310'));
  assert.deepEqual(R.standingAt(deck({ 310: goer, 314: jet({ f: 75.9, r: 6.2, h: 2 }, { isByHand: true }) }), spot('BS6'), '310'), []);
});

test('one stopped askew on an elevator is not taken below from there: it is towed to its place on it first', () => {
  const plan = require('../src/flight/ship/deck/plans/nimitz.js'), { liftFor } = require('../src/flight/ship/deck/lifts.js');
  const use = { isLandingAreaReady: false, isLandingAreaClosed: true, launching: [] }, at = { f: -92.2, r: 26.4, h: 335 };
  const deck = { plan, setFor: 'BOTH', units: [], towed: {}, lost: [], lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: 'AT_DECK' }])),
    jets: { 204: { type: 'FA18', state: 'STANDING', at, to: null, queue: 1, isBelow: true, isByHand: false, isLanded: false } } };
  assert.ok(gap(liftFor(deck, '204', use), at) > 1);
});

test('no way: the answer stands while a parked tanker is measured a little elsewhere each second, and it names the catapult', async () => {
  const k = rollingKit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  let n = 0;
  k.onSecondMore = () => { n += 1; k.pilots.set(71, [-100 + 0.3 * Math.sin(n), 33 + 0.2 * Math.cos(n), TANKER]); };
  const { startDue, blockersOf } = require('../src/flight/ship/deck/tows.js'), { deckOf } = require('../src/flight/ship/deck/room.js');
  const all = k.values().jets, stands = (f, r) => ({ ...all['302'], state: 'STANDING', at: { f, r, h: 270 }, to: null, queue: null }), use = { isLandingAreaReady: false, isLandingAreaClosed: true, launching: ['1', '3', '4'] };
  await k.sec(2);
  const deck = () => { const d = deckOf(k.store.world(), SHIP, k.lookupsFor()); return { ...d, jets: { 600: { ...all['600'], state: 'STANDING', at: { f: 66, r: 33, h: 270 }, to: { f: -127, r: -14.5, h: 351 }, queue: 1, isByHand: true }, 302: stands(46, 33), 321: stands(48, 21) } }; };
  const seen = [];
  for (let s = 0; s < 40; s += 1) {
    await k.sec(1);
    assert.equal(startDue(deck(), use, s * 1000), null);
    seen.push(blockersOf(deck(), '600', use));
  }
  const first = seen.findIndex(by => by !== null);
  assert.ok(first >= 0 && first <= 10, 'known when it was searched for in full');
  assert.ok(seen.slice(first).every(by => by !== null), 'and it stays known');
  assert.deepEqual(seen.at(-1).map(b => b.catapult), ['1']);
  assert.ok(Array.from({ length: 11 }, (_, s) => startDue(deck(), { ...use, launching: ['3', '4'] }, s * 1000)).some(due => due?.side === '600'), 'without it there is one');
});

test('AUTO: where HANDLER ordered a jet it gets to, though its tow is broken off and the deck is set for something else', async () => {
  const k = rollingKit().start();
  await k.sec(30);
  k.type(HANDLER, SHIP, 'TOW 405 BS1');
  await k.sec(25);
  const { to } = k.side('405');
  assert.equal(k.side('405').state, 'TOWED');
  k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'halt', args: { side: '405' } });
  k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'respot', args: { setFor: k.values().setFor } });
  k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'respot', args: { setFor: k.values().setFor === 'BOTH' ? 'RECOVERY' : 'BOTH' } });
  assert.deepEqual([k.side('405').state, k.side('405').to, k.side('405').isByHand], ['STANDING', to, true]);
  await k.min(6, () => { assert.ok(k.side('405').state === 'STANDING' ? k.side('405').to === null || gap(k.side('405').to, to) === 0 : gap(k.side('405').to, to) === 0); });
  assert.deepEqual([k.side('405').state, k.side('405').at], ['STANDING', to]);
});

test('a tow that has just been given another way: what the hook last said of it is of the way before, and holds nobody where that would put it on the new one', async () => {
  const k = rollingKit().start(), world = (kind, args) => { const out = k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind, args }); assert.equal(out.refusal, undefined); };
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  const front = k.sides.filter(s => s !== '405' && k.side(s).state === 'STANDING' && k.side(s).at.f < 40 && k.side(s).at.f > -70).sort((a, b) => k.side(b).at.f - k.side(a).at.f)[0]; // nobody stands before it
  k.type(HANDLER, SHIP, `TOW ${front} -20/5/0`);
  await k.min(4);
  assert.equal(k.side(front).state, 'STANDING');
  k.type(HANDLER, SHIP, 'TOW 405 BS1');
  const comeOf = (side) => k.decks.towedOf(SHIP)[side]?.alongM ?? 0;
  for (let s = 0; s < 120 && comeOf('405') < 90; s += 1) await k.sec(1);
  const { way, to } = k.side('405'), alongM = comeOf('405'), here = W.along(way, alongM);
  assert.ok(alongM >= 90);
  k.dcsHook.dead.add(k.idOf('405')); // DCS has not taken the new way yet
  world('reroute', { side: '405', way: [[here, to]] });
  const p = W.along([[here, to]], alongM), goal = { f: p.f, r: p.r + 2, h: 270 };
  assert.ok(gap(here, p) > 60, 'far from where it is');
  k.type(HANDLER, SHIP, `TOW ${front} 60/0/270`);
  world('start', { side: front, to: goal, way: [[k.side(front).at, { f: 58, r: 6, h: 180 }, goal]] });
  let held = 0;
  await k.sec(60, () => { if (k.decks.towedOf(SHIP)[front]?.isHeld) held += 1; });
  assert.ok(k.side(front).state === 'STANDING' && gap(k.side(front).at, goal) < 1, 'it has got there');
  assert.equal(held, 0);
});
