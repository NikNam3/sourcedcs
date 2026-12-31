/* Where cold jets are parked: the search (src/flight/ship/deck/layout.js, stuck.js; docs/adr/0235). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const { gap, isInLandingArea, placeAt } = require('../src/flight/ship/deck/geometry.js');
const { gapOf } = require('../src/flight/ship/deck/outline.js');
const { hasTugRoom } = require('../src/flight/ship/deck/crew-near.js');
const { rowsOf, shutsDeeper } = require('../src/flight/ship/deck/rows.js');
const { layoutFor, isInWay, liftToWork } = require('../src/flight/ship/deck/layout.js');
const { blockersOf, startOf } = require('../src/flight/ship/deck/tows.js');
const { unstick } = require('../src/flight/ship/deck/stuck.js');
const { isInCatapultArea } = require('../src/flight/ship/deck/catapult-area.js');

const TYPES = ['E2', 'E2', 'S3', 'F14', 'F14', 'F14', 'F14', ...Array(12).fill('FA18')];
const STANDING = { state: 'STANDING', at: null, to: null, queue: null, isBelow: false, isLanded: false, isByHand: false, isLeft: false, mark: null };
const LIFTS = () => Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: 'AT_DECK', since: null }]));
const USE = { isLandingAreaClosed: true, isLandingAreaReady: false, launching: [] };

const settle = (deck, moves) => { for (const { side, to } of moves) Object.assign(deck.jets[side], to ? { at: to } : { state: 'HANGAR', at: null }); return deck; };
/** A deck packed for `setFor`. */
function packed(setFor, more = {}) {
  const jets = Object.fromEntries(TYPES.map((type, i) => [String(100 + i), { ...STANDING, at: { f: 0, r: 0, h: 0 }, type }]));
  const deck = { plan, setFor, jets, units: [], landers: 0, lifts: LIFTS(), towed: {}, ...more };
  return settle(deck, layoutFor(deck, setFor, { isAnew: true }));
}
const standing = (deck) => Object.entries(deck.jets).filter(([, j]) => j.state === 'STANDING').map(([side, j]) => ({ side, ...j.at, type: j.type }));
function assertGood(deck, label) {
  const all = standing(deck);
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(gapOf(a, b) >= 0.5, `${label}: ${a.side} and ${b.side}, ${gapOf(a, b)} m`);
  assert.deepEqual(all.filter(({ side }) => isInWay(deck, deck.jets[side]) && !deck.jets[side].isByHand).map(j => j.side), [], label);
}

test('a launch: every jet in a drawn place of its own type, room for somebody between any two; a deck that is as it should be moves nothing', () => {
  const deck = packed('LAUNCH'), all = standing(deck);
  assertGood(deck, 'LAUNCH');
  assert.equal(all.length, TYPES.length);
  const rows = rowsOf(plan, 'LAUNCH');
  for (const j of all) assert.ok(rows.some(row => row.type === j.type && gap(row, j) < 0.1), `${j.side} ${j.type}`);
  const near = all.map(a => Math.min(...all.filter(b => b !== a).map(b => gapOf(a, b))));
  assert.ok(near.every(m => m >= 1.2), `${near.map(m => m.toFixed(1))}`);
  assert.deepEqual(layoutFor(deck, 'LAUNCH'), []);
});

test('at every drawn place a tug has room ahead of the nose with all the others there: none stands nose to nose with another (human, 2026-12-30)', () => {
  const rows = rowsOf(plan, 'LAUNCH');
  for (const row of rows) assert.ok(hasTugRoom({ plan }, row, rows.filter(o => o !== row)), JSON.stringify(row));
  assert.equal(hasTugRoom({ plan }, { type: 'F14', f: 63, r: 35, h: 165 }, [{ type: 'F14', f: 45, r: 35, h: 0 }]), false);
});

test('a broken jet reshuffles nothing; set for something else it goes below and the others round it', () => {
  const deck = packed('LAUNCH');
  deck.jets['110'].mark = 'DOWN';
  assert.deepEqual(layoutFor(deck, 'LAUNCH'), []);
  const moves = layoutFor(deck, 'BOTH');
  assert.deepEqual(moves.find(m => m.side === '110'), { side: '110', to: null });
  assertGood(settle({ ...deck, setFor: 'BOTH' }, moves), 'BOTH');
});

test('what HANDLER put somewhere stays, in the way or not, and the others are parked clear of it', () => {
  const at = { f: 100, r: 5, h: 90 }, deck = packed('LAUNCH');
  Object.assign(deck.jets['112'], { at, isByHand: true });
  const moves = layoutFor(deck, 'RECOVERY');
  assert.equal(moves.some(m => m.side === '112'), false);
  settle(deck, moves).setFor = 'RECOVERY';
  assertGood(deck, 'RECOVERY');
  assert.deepEqual(deck.jets['112'].at, at);
  assert.ok(standing(deck).every(p => p.side === '112' || !isInLandingArea(plan, p)));
});

test('an elevator somebody stands on is out: another one is kept clear, and none that has a spot kept for players', () => {
  const deck = packed('LAUNCH');
  assert.equal(liftToWork(deck, 'RECOVERY'), '1');
  deck.units = [{ unit: 7, type: 'FA18', ...placeAt(plan, '11') }];
  assert.equal(liftToWork(deck, 'RECOVERY'), '3');
  deck.setFor = 'BOTH';
  settle(deck, layoutFor(deck, 'BOTH'));
  assertGood(deck, 'BOTH');
  for (const no of ['9', '10']) assert.ok(standing(deck).every(p => gap(p, placeAt(plan, no)) > 9), `clear of ${no}`);
});

test('where places are drawn the elevator they leave free stays the one that works, whoever stands on it', () => {
  const deck = packed('LAUNCH');
  assert.equal(liftToWork(deck, 'LAUNCH'), '3');
  deck.units = [{ unit: 7, type: 'SH-60B', ...placeAt(plan, '9') }];
  assert.equal(liftToWork(deck, 'LAUNCH'), '3');
  assert.deepEqual(layoutFor(deck, 'LAUNCH'), []);
});

test('no jet takes a drawn place before a deeper one that another still has to get to', () => {
  const deck = packed('LAUNCH'), [deep] = rowsOf(plan, 'LAUNCH'), before = rowsOf(plan, 'LAUNCH').find(row => row.rank > deep.rank && gap(row, deep) < 34);
  const [last, next] = [deep, before].map(row => standing(deck).find(j => gap(j, row) < 0.1).side);
  for (const side of [last, next]) Object.assign(deck.jets[side], { queue: 1, at: { f: 0, r: 0, h: 180 } });
  assert.equal(shutsDeeper(deck, next, before), true);
  assert.equal(shutsDeeper(deck, last, deep), false);
  Object.assign(deck.jets[last], { queue: null, at: deep });
  assert.equal(shutsDeeper(deck, next, before), false, 'it is there');
});

test('one that shuts in another goes too, though it may stay', () => {
  const deck = packed('LAUNCH'), before = standing(deck), moves = layoutFor(deck, 'RECOVERY'), ok = new Set(moves.map(m => m.side));
  settle(deck, moves).setFor = 'RECOVERY';
  assertGood(deck, 'RECOVERY');
  assert.ok(before.filter(p => isInLandingArea(plan, p)).every(p => ok.has(p.side)));
});

test('one ordered below that cannot get to an elevator: who stands before it is named', () => {
  const deck = packed('LAUNCH'), deep = standing(deck).find(p => gap(p, rowsOf(plan, 'LAUNCH')[0]) < 0.1);
  Object.assign(deck.jets[deep.side], { isBelow: true, queue: 1 });
  assert.equal(blockersOf(deck, deep.side, USE), null, 'nobody has looked for a way yet');
  assert.equal(startOf(deck, deep.side, USE, 0), null);
  assert.ok(Array.isArray(blockersOf(deck, deep.side, USE)), 'no way');
  const free = structuredClone({ ...deck, plan: null });
  free.plan = plan;
  const front = standing(deck).filter(p => p.side !== deep.side).sort((a, b) => b.f - a.f)[0];
  for (const p of standing(deck)) if (![deep.side, front.side].includes(p.side)) Object.assign(free.jets[p.side], { state: 'HANGAR', at: null });
  assert.ok(startOf(free, deep.side, USE, 0), 'with the others gone it goes');
  for (const [n, side] of [front.side, '110', '111', '112', '100', '101'].filter((s, i, all) => free.jets[s] && s !== deep.side && all.indexOf(s) === i).slice(0, 3).entries()) Object.assign(free.jets[side], { state: 'STANDING', at: placeAt(plan, ['11', '9', '7'][n]) });
  assert.equal(blockersOf(free, deep.side, USE).length, 1, 'all are stood on: the one on it is named');
});

test('nothing rolls and none finds a way: asked after some seconds, one that finds no place goes below', () => {
  const deck = packed('BOTH');
  const [one] = standing(deck).filter(p => p.f > 0);
  for (const j of Object.values(deck.jets)) if (j.state === 'STANDING') j.isByHand = true;
  Object.assign(deck.jets[one.side], { isByHand: false, at: { f: -20, r: 4, h: 0 }, to: { ...one }, queue: 1 });
  deck.units = [];
  assert.equal(unstick(deck, USE, 5000), null, 'not yet');
  const found = unstick(deck, USE, 29_000);
  assert.ok(found?.side === one.side || found?.moves?.length > 0, JSON.stringify(found));
  assert.equal(unstick({ ...deck, jets: { ...deck.jets, [one.side]: { ...deck.jets[one.side], state: 'TOWED' } } }, USE, 29_000), null, 'somebody rolls');
});

test('nothing rolls and one that is parked shuts all the others in: it makes way (seen in a run: eight waited for ever behind 321)', () => {
  const at = (f, r, h = -5) => ({ f, r, h }), jet = (type, p, more = {}) => ({ ...STANDING, type, at: p, ...more }), waits = (queue) => ({ queue, isBelow: true });
  const jets = { 101: jet('F14', at(10, 36, -90)), 102: jet('F14', at(-81, -35, 90)), 103: jet('F14', at(-157, 11), waits(5)), 104: jet('F14', at(-146, 18), waits(4)), 204: jet('F14', at(-144, 3), waits(3)), 210: jet('F14', at(-135, 25), waits(6)),
    304: jet('FA18', at(-126, 17), waits(7)), 308: jet('FA18', at(-136, 10), waits(1)), 312: jet('FA18', at(-116, 24), waits(8)), 321: jet('FA18', at(-109, 32)), 600: jet('E2', at(47, 36, -90)), 602: jet('E2', at(-158, -3), waits(9)) };
  const deck = { plan, setFor: 'BOTH', jets, units: [], landers: 0, lifts: LIFTS(), towed: {} }, found = unstick(deck, USE, 29_000);
  assert.equal(found?.moves?.[0].side ?? found?.side, '321', JSON.stringify(found));
  jets['321'].isByHand = true;
  assert.equal(unstick(deck, USE, 29_000), null, 'HANDLER wants it there: NO WAY');
});

test('somebody who taxis over the working elevator moves no jet that is parked before another one', () => {
  const deck = packed('BOTH'), over = { ...deck, units: [{ unit: 9001, type: 'S-3B Tanker', f: 19.3, r: 28, h: 0 }] };
  assert.equal(liftToWork(deck, 'BOTH'), '1');
  assert.notEqual(liftToWork(over, 'BOTH'), '1');
  assert.deepEqual(Object.keys(over.jets).filter(s => isInWay(over, over.jets[s])), []);
});

test('while a catapult launches the deck is set all the same, clear of it; and nobody goes below for what opens again', () => {
  const deck = packed('LAUNCH'), use = { ...USE, launching: ['1'] };
  deck.setFor = 'RECOVERY';
  const first = Object.keys(deck.jets).filter(s => deck.jets[s].state === 'STANDING' && deck.jets[s].at.f < 40).sort((a, b) => deck.jets[b].at.f - deck.jets[a].at.f)[0]; // farther ahead they are shut in by the launch
  deck.jets[first].queue = 1;
  const found = startOf(deck, first, use, 0);
  assert.ok(found && !isInCatapultArea(plan, found.to, '1', deck.jets[first].type));
  // the bow is full but for the launching catapult, and landings go on: it waits
  assert.equal(unstick(deck, { isLandingAreaClosed: false, isLandingAreaReady: true, launching: ['1', '2'] }, 29_000)?.moves, undefined);
});
