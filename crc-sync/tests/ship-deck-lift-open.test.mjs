/* A respot always ends (ship/deck/{lift-open,stuck}.js; ADR 0235): decks of the random runs of 2026-12-29 on which every elevator was stood over or had the next player's spot, and the others waited to go below for ever. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const { placeAt } = require('../src/flight/ship/deck/geometry.js');
const L = require('../src/flight/ship/deck/lifts.js');
const O = require('../src/flight/ship/deck/lift-open.js');
const P = require('../src/flight/ship/deck/opening.js');
const T = require('../src/flight/ship/deck/tows.js');
const { unstick } = require('../src/flight/ship/deck/stuck.js');
const { deckOf } = require('../src/flight/ship/deck/room.js');
const { isInWay, mayStay } = require('../src/flight/ship/deck/layout.js');
const { deckInputs } = require('../src/flight/ship/deck-due.js');
const { shipInputs } = require('../src/flight/ship/due.js');

const USE = { isLandingAreaClosed: true, isLandingAreaReady: false, launching: [] };
const JET = { state: 'STANDING', at: null, to: null, queue: null, since: null, way: null, lift: null, isBelow: false, isLanded: false, isByHand: false, isLeft: false, mark: null };
const PARKED = { unit: 71, type: 'S-3B Tanker', f: -11, r: 33.5, h: 0 }; // over elevator 2
const typeOf = (side) => WING.find(j => j.side === side).type;
const at = (side, f, r, h, more) => [side, { ...JET, type: typeOf(side), at: { f, r, h }, ...more }];
const below = (queue) => ({ queue, isBelow: true });
const lifts = (now = 0) => Object.fromEntries(['1', '2', '3', '4'].map(no => [no, { state: 'AT_DECK', since: now }]));
const deck = (jets, more) => ({ plan, setFor: 'BOTH', jets: Object.fromEntries(jets), units: [PARKED], landers: 0, towed: {}, lifts: lifts(), ...more });
/** As the runtime asks: each second, and what was not found yet is remembered. */
const next = (d) => { for (let s = 7; s < 60; s += 1) { const move = unstick(d, USE, s * 1000); if (move) return move; } return null; };

const OVER_ALL = [
  at('100', 10, 35.8, -90), at('204', -85, -31.2, 90), at('314', -75, -35.2, 90), at('316', -92, 34.8, -90), at('321', -51, -35.2, 90), at('400', -41, -35.2, 90), at('403', -114, -35.2, 90), at('405', -65, -35.2, 90),
  at('407', -31, -35.2, 90), at('600', -82, 35.8, -90), at('210', 106, 1.8, 180, below(1)), at('310', 91, 6.8, 180, below(3)), at('721', 73, 2.8, 180, below(5)), at('308', 125, 1.8, 180, { queue: 14, to: { f: -81, r: 35.8, h: -90 } })];
/** Two over elevator 3: the first left it, the one that waited took its place instead of going below, and so on for ever. */
const TWO_OVER = [
  at('100', -37, -35.2, 90), at('204', -82, 35.8, -90), at('210', -57, -35.2, 90), at('308', -67, -35.2, 90), at('316', -77, -35.2, 90), at('321', -87, -35.2, 90), at('407', -114, -35.2, 90), at('410', -47, -35.2, 90),
  at('602', -100, 34.8, -90), at('721', 11, 35.8, -90), at('600', 125, -13.2, 180, below(9))];
const NO_PLACE = [
  at('100', -37, -35.2, 90), at('204', -85, -35.2, 90), at('210', -90, 34.8, -90), at('308', -100, 34.8, -90), at('316', -61, -35.2, 90), at('407', -114, -35.2, 90), at('410', -51, -35.2, 90), at('600', -71, -35.2, 90),
  at('721', 11, 35.8, -90), at('321', 125, 1.8, 180, { queue: 8, to: { f: -78, r: -35.2, h: 90 } }), at('602', 132, 10.8, 180, { queue: 7, to: { f: -68, r: -35.2, h: 90 } })];

for (const [name, SCENE] of [['three wait to go below and no elevator can carry', OVER_ALL], ['one waits to go below and two have to leave the elevator', TWO_OVER]]) test(`${name}: the respot ends all the same, and no elevator moves under anybody`, () => {
  const k = shipKit({ files: [deckFile({ airWing: WING.filter(j => SCENE.some(([s]) => s === j.side)) })] }), facts = () => k.fact(SHIP, 'deckJets').values;
  k.units = { here: [], left: [] };
  k.lookups.deckUnits = () => k.units;
  const now = () => deckOf(k.world(), SHIP, k.lookups);
  const pass = () => { for (;;) { const [due] = [...shipInputs(k.world(), k.lookups, k.now()), ...deckInputs(k.world(), SHIP, k.lookups, k.now())]; if (!due) return; assert.equal(k.apply(due).refusal, undefined); } };
  pass();
  k.units = { here: [PARKED], left: [] };
  const world = k.world(), ship = world.places[SHIP], jets = Object.fromEntries(SCENE.map(([side, j]) => [side, { ...facts().jets[side], ...j }]));
  k.setWorld({ ...world, places: { ...world.places, [SHIP]: { ...ship, facts: { ...ship.facts, deckJets: { ...ship.facts.deckJets, values: { ...facts(), setFor: 'BOTH', isRespotDue: false, jets, lifts: lifts(k.now()) } } } } } });
  assert.deepEqual(O.carries(now(), USE), []);
  const isOver = () => Object.values(facts().jets).every(j => j.queue === null && !['TOWED', 'RIDING'].includes(j.state));
  let s = 0;
  for (; s < 900 && !isOver(); s += 1) {
    k.at(k.now() + 1000);
    pass();
    const d = now();
    for (const no of Object.keys(d.lifts).filter(l => d.lifts[l].state !== 'AT_DECK')) assert.deepEqual(P.standingOver(d, no), [], `elevator ${no}`);
  }
  assert.ok(isOver(), 'it ends');
  assert.deepEqual(Object.keys(jets).filter(side => { const j = facts().jets[side]; return j.state === 'STANDING' && isInWay(now(), j); }), []);
});

test('one that finds no place on deck goes below by an elevator that is opened for it', () => {
  const d = deck(NO_PLACE);
  assert.deepEqual(P.standingOver(d, '4').map(o => o.side).sort(), ['204', '407'], 'the only one that is not kept for the next player');
  assert.deepEqual(next(d), { moves: [{ side: '602', to: null }] });
  d.jets['602'] = { ...d.jets['602'], isBelow: true, to: null };
  const move = next(d);
  assert.ok(move.to ?? move.moves[0].to, 'then one of those over it leaves it, or a place is found after all');
});

test('none is parked over the last elevator while others wait to go below', () => {
  const d = deck(NO_PLACE.filter(([side]) => side !== '204')), over = placeAt(plan, plan.elevators[1].places[0]);
  d.jets['602'] = { ...d.jets['602'], ...below(7), to: null };
  d.jets['407'] = { ...d.jets['407'], at: { f: 114, r: -4.2, h: 180 }, queue: 2 };
  assert.deepEqual(O.carries(d, USE), ['1']);
  assert.equal(O.shutsLast(d, '407', over, USE), true);
  assert.equal(O.shutsLast(d, '407', { f: -51, r: -35.2, h: 90 }, USE), false);
  d.jets['602'].queue = null;
  assert.equal(O.shutsLast(d, '407', over, USE), false, 'nobody waits');
});

test('one an older layout put near the deck\'s edge, shut in by the stack, is in nobody\'s way', () => {
  const [side, old] = at('204', -118, 28, -65), d = deck([[side, old]], { setFor: 'LAUNCH' });
  assert.equal(mayStay(d, 'LAUNCH', old), false, 'nobody is parked there now');
  assert.equal(isInWay(d, old), false);
  assert.equal(isInWay(d, { ...old, at: { f: 60, r: 0, h: 180 } }), true, 'in the middle of the deck');
});

test('where nothing can be opened it says why: who stands over the elevators, and which wait for the next player', () => {
  const d = deck(OVER_ALL.map(([side, j]) => [side, j.queue === null ? { ...j, isByHand: true } : { ...j, isByHand: !j.isBelow }]));
  const by = T.blockersOf(d, '210', USE), kept = Object.keys(d.lifts).filter(no => L.isKept(d, no));
  assert.deepEqual([...new Set(by.map(b => b.side).filter(Boolean))].sort(), ['204', '316', '403', '600']);
  assert.ok(by.some(b => b.unit === 71));
  assert.deepEqual(by.filter(b => b.lift).map(b => b.lift), kept.filter(no => !P.standingOver(d, no).length));
});
