/* Every elevator that is free works, the one at the landing area's edge too (ship/deck/{lifts,tows,stuck}.js; ADR 0235). The human, 2026-12-29: "the algorithm never uses the nr 4 elevator, even if its free". */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const { placeAt } = require('../src/flight/ship/deck/geometry.js');
const { nextSpot } = require('../src/flight/ship/deck/room.js');
const L = require('../src/flight/ship/deck/lifts.js');
const T = require('../src/flight/ship/deck/tows.js');
const { unstick } = require('../src/flight/ship/deck/stuck.js');

const CLOSED = { isLandingAreaClosed: true, isLandingAreaReady: false, launching: [] }, READY = { ...CLOSED, isLandingAreaClosed: false, isLandingAreaReady: true };
const JET = { type: 'FA18', state: 'STANDING', at: null, to: null, queue: null, since: null, way: null, lift: null, isBelow: false, isLanded: false, isByHand: false, isLeft: false, mark: null };
const p = (f, r, h) => ({ f, r, h });
const deck = (jets, more = {}) => ({ plan, setFor: 'LAUNCH', jets, units: [], landers: 0, towed: {}, lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: 'AT_DECK', since: 0 }])), ...more });
const on = (no, i = 0) => ({ ...JET, at: placeAt(plan, plan.elevators[no].places[i]) });
const player = (spot) => { const { f, r, h } = placeAt(plan, String(spot)); return { unit: spot, type: 'FA-18C_hornet', f, r, h }; };
const four = placeAt(plan, plan.elevators[4].places[0]);

test('the elevator with the spot DCS gives the next player, in a Hornet or a Tomcat, carries nothing; the others may', () => {
  const kept = (units, jets = {}) => { const d = deck(jets, { units: units.map(player) }); return [nextSpot(d, 'FA18'), nextSpot(d, 'F14'), Object.keys(d.lifts).filter(no => L.isKept(d, no))]; };
  assert.deepEqual(kept([]), [5, 5, ['2']]);
  assert.deepEqual(kept([5]), [6, 7, ['2', '4']], 'a Tomcat needs the spot beside it free too');
  assert.deepEqual(kept([6]), [5, 7, ['2', '4']]);
  assert.deepEqual(kept([5, 6]), [7, 7, ['4']]);
  assert.deepEqual(kept([5, 6, 7, 8]), [9, 9, ['3']]);
  assert.deepEqual(kept(Object.keys(plan.spots).map(Number)), [null, null, []], 'nobody can come');
  assert.deepEqual(kept([7, 8]), [5, 5, ['2']], 'players on it, but the next one goes elsewhere: only its opening counts');
});

test('nor does one it would come to once those on it are below: that player would appear over the hole', () => {
  const both = { 300: on('2'), 301: on('2', 1) }, d = deck(both);
  assert.equal(nextSpot(d, 'FA18'), 7);
  assert.deepEqual(['1', '2', '3', '4'].filter(no => L.isKept(d, no)), ['2', '4']);
});

test('with 1 and 3 in use a jet comes up by 4 while the next player comes to another elevator', () => {
  const busy = { 300: on('1'), 301: on('3') }, raised = (use, units = []) => L.liftToRaise(deck(busy, { units }), use)?.lift ?? null;
  assert.equal(raised(CLOSED), '4');
  assert.equal(raised(READY), null, 'jets land beside it');
  assert.equal(raised(CLOSED, [player(5)]), null, 'a Tomcat would come to 7');
  assert.equal(raised(CLOSED, [player(5), player(6)]), null);
  assert.equal(raised(CLOSED, [{ unit: 9, type: 'SH-60B', f: -100.6, r: -31, h: 0 }]), null, 'the rescue helicopter stands on it');
});

test('one that is away when the next player gets a spot on it comes back with what it has, and takes no more', () => {
  const below = { ...JET, state: 'HANGAR', at: p(...plan.hangar.places[0]) }, rides = { ...on('4'), state: 'RIDING', lift: '4' }, busy = { 300: on('1'), 301: on('3') };
  const d = (units) => { const all = deck({ ...busy, 400: below, 401: rides }, { units: units.map(player) }); all.lifts['4'] = { state: 'AT_HANGAR', since: 0 }; return all; };
  assert.equal(L.liftToRaise(d([]), CLOSED)?.lift, '4', 'one more joins');
  assert.equal(L.liftToRaise(d([5, 6]), CLOSED), null);
  assert.deepEqual(T.keepsLift(d([5, 6]), '4', 0), [], 'nothing holds it below');
});

test('one that goes below takes the elevator nearest to it', () => {
  const goes = { ...JET, at: p(-120, -12, 0), isBelow: true, queue: 1 };
  assert.deepEqual(L.liftFor(deck({ 200: goes }, { setFor: 'BOTH' }), '200', CLOSED), four);
  assert.notDeepEqual(L.liftFor(deck({ 200: goes }, { setFor: 'BOTH' }), '200', READY), four);
});

test('one that waits, finds no place and cannot go below stays where it is, when it is in nobody\'s way', () => {
  // the deck where one that had come up by elevator 3 waited for ever, 2026-12-29
  const all = [[100, 'F14', -120, 1, -5], [101, 'F14', -132, -6, -5], [102, 'F14', -61, 14, -5], [103, 'F14', -157, 0, -5], [104, 'F14', -61, 3, -5], [204, 'F14', -157, 11, -5], [210, 'F14', -81, 19, -5], [302, 'FA18', -123, 18, -5], [304, 'FA18', -126, -16, -5], [310, 'FA18', -110, 29, -5], [314, 'FA18', -91, 4, -5], [316, 'FA18', -103, 20, -5], [321, 'FA18', -136, 25, -5], [400, 'FA18', -142, 4, -5], [401, 'FA18', -158, -10, -5], [403, 'FA18', 11, 36, -90], [405, 'FA18', 1, 36, -90], [407, 'FA18', -105, 10, -5], [410, 'FA18', -81, -3, -5], [721, 'S3', -79, 9, -5]];
  const waits = { ...on('3'), queue: 1 }, full = deck({ 308: waits, ...Object.fromEntries(all.map(([side, type, f, r, h]) => [side, { ...JET, type, at: p(f, r, h) }])) }, { setFor: 'BOTH' });
  let found = null;
  for (let s = 0; s < 60 && !found; s += 1) found = T.startDue(full, CLOSED, s * 1000) ?? unstick(full, CLOSED, s * 1000);
  assert.equal(found?.side, '308');
  assert.ok(Math.hypot(found.to.f - waits.at.f, found.to.r - waits.at.r) < 2, JSON.stringify(found.to));
});
