/* Nothing is over an elevator's opening when it moves (ship/deck/{opening,lifts,tows}.js, deck-due.js; ADR 0235). The human, 2026-12-29: "the elevators dont check if the space
   above the elevtors are free before they decide if they move aircraft". */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { rollingKit } from './helpers/deck-kit.mjs';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const { isInside, placeAt } = require('../src/flight/ship/deck/geometry.js');
const L = require('../src/flight/ship/deck/lifts.js');
const T = require('../src/flight/ship/deck/tows.js');
const W = require('../src/flight/ship/deck/way.js');
const { isInWay } = require('../src/flight/ship/deck/layout.js');
const { deckInputs } = require('../src/flight/ship/deck-due.js');
const { deckView } = require('../src/flight/ship/deck-view.js');
const { stockMove } = require('../src/flight/ship/deck/stock.js');

const HANDLER = 'CV_HANDLER', SEC = 1000, USE = { isLandingAreaClosed: true, isLandingAreaReady: false, launching: [] };
const JET = { type: 'FA18', state: 'STANDING', at: null, to: null, queue: null, since: null, way: null, lift: null, isBelow: false, isLanded: false, isByHand: false, isLeft: false, mark: null };
const p = (f, r, h) => ({ f, r, h });
const OPENING = Object.fromEntries(Object.entries({ // written out again: the test does not ask the code what the code uses
  1: [[16.8, 38], [16.8, 20.7], [39, 20.7], [39.3, 29.5], [44.6, 38]], 2: [[-31.2, 38], [-31, 20.7], [-9, 20.7], [-8.6, 29.5], [-3.4, 38]],
  3: [[-111.5, 32], [-109.6, 25], [-109.8, 20], [-88.2, 20], [-86.6, 30], [-84, 38], [-111.5, 38]], 4: [[-114.2, -38.4], [-114.4, -22.4], [-93.4, -22.2], [-88.2, -38.2]] }));
const LONG = { FA18: [8.55, 8.5, 4.2, -1.8], F14: [9.55, 9.5, 5.08, -6.5], E2: [8.8, 8.8, 4.47, -1], S3: [8.15, 8.1, 4.5, 0], H60: [6.3, 8, 1.7, -7] };
/** Its nose, tail and wing tips, and a point every metre between nose and tail. */
function pointsOf(j) {
  const [nose, tail, wing, x] = LONG[j.type] ?? LONG.F14, c = Math.cos(j.h * Math.PI / 180), s = Math.sin(j.h * Math.PI / 180);
  return [...Array.from({ length: Math.floor(nose + tail) + 1 }, (_, i) => [nose - i, 0]), [-tail, 0], [x, wing], [x, -wing]].map(([a, b]) => ({ f: j.f + a * c - b * s, r: j.r + a * s + b * c }));
}
const isOver = (no, j) => pointsOf(j).some(q => isInside(OPENING[no], q));

/** A deck that is worked, its jets put where they are asked for; the elevator is told by the state it has. */
function worked({ jets, lifts = {}, units = [], setFor = 'BOTH' }) {
  const k = shipKit({ files: [deckFile()], now: 100_000 });
  k.lookups.deckUnits = () => ({ here: [], left: [] });
  for (const input of deckInputs(k.world(), SHIP, k.lookups, k.now())) assert.ok(!k.apply(input).refusal, input.kind);
  k.lookups.deckUnits = () => ({ here: units, left: [] });
  k.type(HANDLER, SHIP, 'DECK HAND');
  const world = k.world(), place = world.places[SHIP], fact = place.facts.deckJets, all = { ...fact.values.jets };
  for (const s of Object.keys(all)) all[s] = { ...all[s], state: 'LOST', at: null };
  for (const [s, j] of Object.entries(jets)) all[s] = { ...all[s], ...JET, ...j };
  const values = { ...fact.values, setFor, jets: all, lifts: Object.fromEntries(Object.keys(fact.values.lifts).map(no => [no, { state: lifts[no] ?? 'AT_DECK', since: 0 }])) };
  k.setWorld({ ...world, places: { ...world.places, [SHIP]: { ...place, facts: { ...place.facts, deckJets: { ...fact, values } } } } });
  k.due = () => deckInputs(k.world(), SHIP, k.lookups, k.now()).filter(({ kind }) => ['ride', 'lifted'].includes(kind)).map(({ kind, args }) => `${kind} ${args.lift}`);
  k.view = () => deckView(k.world(), SHIP, k.lookups, k.now());
  return k;
}
const on = (no, i = 0, more = {}) => ({ at: placeAt(plan, plan.elevators[no].places[i]), ...more });
const across = { state: 'TOWED', at: p(60, 22, 180), to: p(-60, 22, 180), since: 80_000, way: [[p(60, 22, 180), p(-60, 22, 180)]] }; // 20 seconds on its way: over elevator 1

test('the openings the rules use are those FLIGHT DECK draws', () => {
  for (const [no, outline] of Object.entries(OPENING)) assert.deepEqual(plan.elevators[no].opening.map(([f, r]) => [f, r]), outline, no);
  for (const { places, opening } of Object.values(plan.elevators)) for (const n of places) assert.ok(isInside(opening, placeAt(plan, n)), n);
});

test('a loaded elevator stays at the deck while a wing, a nose, a pilot or a tow is over its opening, and goes when they are gone', () => {
  const rider = on('1', 0, { isBelow: true });
  assert.deepEqual(worked({ jets: { 403: rider } }).due(), ['ride 1']);
  assert.deepEqual(worked({ jets: { 403: rider, 405: { at: p(8, 27, 0) } } }).due(), [], 'the nose of one parked behind it, whose middle is 9 m from the opening');
  assert.deepEqual(worked({ jets: { 403: rider, 405: across } }).due(), []);
  assert.deepEqual(worked({ jets: { 403: rider }, units: [{ unit: 7, type: 'FA-18C_hornet', f: 28, r: 14, h: 90 }] }).due(), [], 'a pilot who taxis');
  assert.deepEqual(worked({ jets: { 403: rider, 405: { ...across, at: p(-40, 22, 180), way: [[p(-40, 22, 180), p(-60, 22, 180)]], since: 99_000 } } }).due(), ['ride 1'], 'one that is past it');
});

test('one that is down comes up only when nobody is over its opening, with a jet on it and empty; the view names who is', () => {
  const rides = { ...on('1'), state: 'RIDING', lift: '1' }, lifts = { 1: 'AT_HANGAR' };
  for (const jets of [{ 403: rides }, {}]) {
    assert.deepEqual(worked({ jets, lifts }).due(), ['lifted 1']);
    assert.deepEqual(worked({ jets: { ...jets, 405: { at: p(8, 27, 0) } }, lifts }).due(), []);
    assert.deepEqual(worked({ jets, lifts, units: [{ unit: 7, type: 'FA-18C_hornet', f: 28, r: 14, h: 90 }] }).due(), []);
    assert.deepEqual(worked({ jets: { ...jets, 405: { at: p(28, 10, 0) } }, lifts }).due(), ['lifted 1'], 'one parked clear of it');
  }
  const seen = worked({ jets: { 403: rides, 405: { at: p(8, 27, 0) } }, lifts }).view().lifts;
  assert.deepEqual([seen['1'].over, seen['3'].over], [['405'], []]);
});

test('the rescue helicopter and a player on a spot count for the elevator they stand on or reach over', () => {
  const [f, r] = plan.helicopters.spots[plan.helicopters.rescueSpot.RECOVERY];
  assert.deepEqual(worked({ jets: { 403: { ...on('4'), state: 'RIDING', lift: '4' } }, lifts: { 4: 'AT_HANGAR' }, units: [{ unit: 9, type: 'SH-60B', f, r, h: 0 }] }).due(), []);
  assert.deepEqual(worked({ jets: {}, lifts: { 3: 'AT_HANGAR' }, units: [{ unit: 9, type: 'F-14B', f: -114, r: 28, h: -65 }] }).due(), []);
});

test('no jet is sent up or down with an elevator one parked beside it reaches over: another one is taken, or that one leaves first', () => {
  const beside = { ...JET, at: p(8, 27, 0) }, deck = (jets) => ({ plan, setFor: 'LAUNCH', jets, units: [], landers: 0, towed: {}, lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: 'AT_DECK', since: 0 }])) });
  const below = Object.fromEntries([0, 1, 2, 13].map(i => [String(400 + i), { ...JET, state: 'HANGAR', at: p(...plan.hangar.places[i]) }]));
  assert.equal(L.liftToRaise(deck({ ...below }), USE)?.lift, '1');
  assert.equal(L.liftToRaise(deck({ ...below, 300: beside }), USE)?.lift, '3');
  const all = { ...below, 300: beside, 301: { ...JET, at: p(-119, 26, 0) }, 302: { ...JET, at: p(-120, -30, 0) } };
  assert.equal(L.liftToRaise(deck(all), USE), null);
  assert.equal(stockMove(deck(all), USE, 0, false), null, 'AUTO sends for none');
  const goes = { ...JET, at: p(60, 0, 180), isBelow: true, queue: 1 }, liftOf = (at) => Object.keys(OPENING).find(no => at && isInside(OPENING[no], at)) ?? null;
  assert.equal(liftOf(L.liftFor(deck({ 200: goes }), '200', USE)), '1');
  assert.notEqual(liftOf(L.liftFor(deck({ 200: goes, 300: beside }), '200', USE)), '1');
  assert.deepEqual(L.liftsToClear(deck({ 200: goes, 300: beside })).find(l => l.places.includes('11')).sides, ['300'], 'it goes first');
});

test('RAISE is refused with the names of those over the elevators', () => {
  const k = worked({ jets: { 403: { state: 'HANGAR', at: p(...plan.hangar.places[0]) }, 405: { at: p(8, 27, 0) }, 321: { at: p(-119, 26, 0) }, 410: on('2'), 400: { at: p(-120, -30, 0) } }, setFor: 'LAUNCH' }), said = k.type(HANDLER, SHIP, 'RAISE 403');
  assert.equal(said.refusal, 'NO_ELEVATOR');
  assert.match(String(said.detail), /405/);
  assert.match(String(said.detail), /321/);
});

test('a tow waits with all of it clear of the hole, its nose too', () => {
  for (const type of ['FA18', 'F14']) for (const [from, to] of [[p(75, 22, 180), p(-60, 22, 180)], [p(28, -20, 90), p(28, 32, 90)], [p(-30, 14, 0), p(75, 14, 0)]]) {
    const way = [Array.from({ length: 60 }, (_, i) => ({ f: from.f + (to.f - from.f) * i / 59, r: from.r + (to.r - from.r) * i / 59, h: from.h }))];
    const at = T.waitsAt({ plan, lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: no === '1' ? 'GOING_UP' : 'AT_DECK' }])) }, way, 0, type), crosses = way[0].some(q => isOver('1', { ...q, type }));
    assert.equal(at < Infinity, crosses, JSON.stringify(from));
    if (crosses) assert.ok(!isOver('1', { ...W.along(way, at + 2), type }), `${type} ${JSON.stringify(W.along(way, at))}`); // it rolls two metres in the second it is told
  }
});

test('a tow held before the hole and the elevator that comes do not wait for each other; one held over it keeps it', () => {
  const way = [Array.from({ length: 60 }, (_, i) => p(75 - i * 2, 22, 180))], jet = { ...JET, state: 'TOWED', at: way[0][0], to: way[0].at(-1), since: 0, way };
  const deck = (alongM, isHeld) => ({ plan, setFor: 'BOTH', jets: { 403: jet }, units: [], landers: 0, towed: { 403: { alongM, isHeld } }, lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: no === '1' ? 'AT_HANGAR' : 'AT_DECK', since: 0 }])) });
  const holds = T.waitsAt(deck(0, false), way, 0, 'FA18'), keeps = (alongM, isHeld) => T.keepsLift(deck(alongM, isHeld), '1', 0).length === 1;
  for (const over of [0, 1, 2, 3]) assert.equal(keeps(holds + over, true), false, `${over} m farther than told`);
  const byClock = { ...deck(0, false), towed: {}, jets: { 403: { ...jet, to: placeAt(plan, '11'), way: [Array.from({ length: 40 }, (_, i) => p(28, -45 + i * 2, 90))], isBelow: true } } };
  assert.deepEqual(T.keepsLift(byClock, '1', 600_000), [], 'and one only the clock moves');
  assert.equal(keeps(holds + 2, false), true, 'it rolls, and cannot stop before it');
  assert.equal(keeps(holds + 12, true), true);
  assert.equal(keeps(0, false), false, 'it is far away: it will wait');
});

test('one left standing over an elevator that is away is towed off it by AUTO; one HANDLER put there stays, and is named', () => {
  const at = p(-79.3, 25.5, -90), deck = (state, more = {}) => ({ plan, setFor: 'LAUNCH', jets: { 403: { ...JET, at: p(-83, 25, -90), isLanded: true, ...more } }, units: [], landers: 0, towed: {}, lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: no === '3' ? state : 'AT_DECK', since: 0 }])) });
  assert.ok(isOver('3', { ...p(-83, 25, -90), type: 'FA18' }) && !isOver('3', { ...at, type: 'FA18' }));
  assert.equal(isInWay(deck('AT_HANGAR'), deck('AT_HANGAR').jets['403']), true);
  assert.deepEqual(T.keepsLift(deck('AT_HANGAR', { isByHand: true }), '3', 0), [{ side: '403' }]);
});

test('over whole respots no aircraft has any part over an elevator that is not up, and none of it takes longer for that', async () => {
  const BIG = [...WING, ...['500', '501', '502', '503', '504', '505'].map(side => ({ side, type: 'FA18' })), { side: '110', type: 'F14' }], k = rollingKit({ sides: BIG.map(j => j.side), airWing: BIG }).start(), over = new Set();
  const isDone = () => { const { jets, lifts, isRespotDue } = k.values(); return !isRespotDue && Object.values(jets).every(j => j.queue === null && !['TOWED', 'RIDING'].includes(j.state) && j.lift === null) && Object.values(lifts).every(l => l.state === 'AT_DECK'); };
  const run = async (minutes) => { let s = 0, still = 0; for (; s < minutes * 60 && still < 45; s += 1) {
    await k.sec(1);
    const { jets, lifts } = k.values();
    for (const no of Object.keys(lifts).filter(n => lifts[n].state !== 'AT_DECK')) for (const side of k.sides) if (['STANDING', 'TOWED'].includes(jets[side].state) && isOver(no, { ...k.at(side), type: jets[side].type })) over.add(`${side} ${jets[side].state} over ${no} ${lifts[no].state}`);
    still = isDone() ? still + 1 : 0;
  } return (s - still) / 60; };
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(30);
  k.type(HANDLER, SHIP, 'RESPOT BOTH');
  const both = await run(30);
  k.type(HANDLER, SHIP, 'DECK AUTO');
  k.type(HANDLER, SHIP, 'RESPOT LAUNCH');
  const launch = await run(30);
  assert.deepEqual([...over], []);
  assert.ok(isDone() && both < 28 && launch < 18, `${both} and ${launch} minutes`);
  assert.ok(SEC);
});

test('the rescue helicopter goes to another spot when the deck is set for a launch: jets stand on the one it has for landings', () => {
  const { spotFor, isOnSpot } = require('../src/flight-runtime/ships/rescue/spot.js'), { spots } = plan.helicopters, at = (no) => ({ f: spots[no][0], r: spots[no][1] });
  const empty = (setFor) => ({ plan, setFor, jets: {}, units: [], landers: 0, towed: {}, lifts: Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: 'AT_DECK', since: 0 }])) });
  assert.deepEqual(spotFor(plan, empty('LAUNCH'), [], 0).shut, ['1', '2', '3', '4', '5', '6', '7']);
  assert.deepEqual(spotFor(plan, empty('RECOVERY'), [], 0).shut, ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual([isOnSpot(plan, at(7)), isOnSpot(plan, at(8)), isOnSpot(plan, at(5))], [true, true, false]);
});
