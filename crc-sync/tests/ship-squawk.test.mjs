// The side number and the squawk of a jet of the air wing (docs/adr/0231): flight/ship-aircraft/{side,squawk}.js, nose-numbers.js, the allocator's reserve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { shipKit, deckFile, carrierFile, WING, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { linkInputs, flightsToMake } = require('../src/flight/ship-aircraft/link-due.js');
const { createNoseNumbers } = require('../src/flight-runtime/ships/nose-numbers.js');
const { CodeAllocator, isAutoAssignable } = require('../src/codes/code-allocator.js');
const { checkDeckPlan } = require('../src/facility/schema-ship-deck.js');

const HANDLER = 'CV_HANDLER';
const ok = (out) => { assert.ok(!out.refusal, JSON.stringify(out)); return out; };
const coded = () => deckFile({ airWing: WING.map(j => ({ ...j, code: `5${j.side}`.replace('00', '77').replace('8', '7') })) });
const kit = (units) => shipKit({ files: [coded()], units });
const links = (k) => { for (let n = 0; n < 9; n++) { const [due] = linkInputs(k.world(), k.lookups); if (!due) return; ok(k.apply(due)); } assert.fail('it never comes to rest'); };
const nose = (side) => ({ callsign: 'CHEVY11', type: 'FA-18C_hornet', side });

test('a player has the number on his nose, and the flight made for him its code', () => {
  const k = kit({ 71: nose('403') }), id = k.jet({ unit: 71, type: 'FA-18C_hornet' });
  links(k);
  assert.equal(k.jetNow(id).side, '403');
  ok(k.type(HANDLER, id, 'LIST'));
  const [create] = flightsToMake(k.world(), k.lookups);
  assert.equal(create.beacon, '5403');
});

test('nothing is said while the mission has not answered; a number another jet has is not his', () => {
  const k = kit({ 71: { ...nose(null), isUnread: true }, 72: nose('403') }), first = k.jet({ unit: 71 }), other = k.jet({ side: '403' }), second = k.jet({ unit: 72 });
  links(k);
  assert.deepEqual([first, other, second].map(id => k.jetNow(id).side), [null, '403', null]);
});

test('a filed plan: his flight gets the code of his side number while he stands on deck, not once a clearance names one', () => {
  const k = kit({ 71: nose('403'), 72: { ...nose('314'), callsign: 'CHEVY12' } });
  const file = (callsign, beacon, n) => ok(k.apply({ source: 'world', create: { callsign, rules: 'IFR', planRef: `dd1801:${n}`, holder: 'CV_DEP', plan: 'FILED', beacon } })).item.cause.subjectId;
  const [a, b] = [file('CHEVY11', '1234', 1), file('CHEVY12', '1235', 2)];
  ok(k.type('CV_DEP', b, 'C REL'));
  for (const unit of [71, 72]) ok(k.type(HANDLER, k.jet({ unit }), 'LIST'));
  links(k);
  assert.deepEqual([k.world().flights[a].beacon, k.world().flights[b].beacon], ['5403', '1235']);
});

test('a code another flight has stays with that one', () => {
  const k = kit({ 71: nose('403') });
  ok(k.apply({ source: 'world', create: { callsign: 'DODGE11', rules: 'IFR', planRef: 'dd1801:1', holder: 'CV_DEP', plan: 'FILED', beacon: '5403' } }));
  ok(k.type(HANDLER, k.jet({ unit: 71 }), 'LIST'));
  links(k);
  assert.equal(flightsToMake(k.world(), k.lookups)[0].beacon, undefined);
});

test('the allocator never draws a code that is kept', () => {
  const codes = new CodeAllocator({ clock: { now: () => 0 } });
  codes.reserve(['0101']);
  assert.notEqual(codes.free({ random: () => 0 }), '0101', 'nor offered for flight following');
  assert.notEqual(codes.allocate('f1', { random: () => 0 }), '0101');
});

test('the shipped air wing: a code for each, one the allocator could draw; a wrong one stops start-up', () => {
  const { deckPlan } = JSON.parse(readFileSync(new URL('../config/efsp-facility-carrier.json', import.meta.url))).ships[SHIP];
  assert.ok(deckPlan.airWing.every(j => isAutoAssignable(j.code)));
  const bad = (code) => checkDeckPlan('x', { orders: true, plan: 'NIMITZ', airWing: [{ side: '403', type: 'FA18', code }, { side: '314', type: 'FA18', code: '5314' }] });
  assert.deepEqual([bad('5403'), bad('5400') !== null, bad('5408') !== null, bad('5314') !== null, checkDeckPlan('x', carrierFile().ships[SHIP].deckPlan)], [null, true, true, true, null]);
});

test('the mission is asked for its nose numbers until it answers, and again for another one', () => {
  const asked = [];
  let now = 0;
  const n = createNoseNumbers({ orders: { ask: (what, lua, done) => asked.push(done) }, wallClock: { now: () => now }, hasShips: true });
  n.tick();
  assert.deepEqual(n.of('Hat 1-1'), { side: null, isUnread: true });
  asked[0](false, null);
  now = 60_000;
  n.tick();
  asked[1](true, { numbers: { 'Hat 1-1': '403', 'Hat 1-2': '12' } });
  assert.deepEqual(['Hat 1-1', 'Hat 1-2', 'constructor'].map(x => n.of(x)), [{ side: '403', isUnread: false }, { side: null, isUnread: false }, { side: null, isUnread: false }]);
  n.reset();
  assert.equal(n.of('Hat 1-1').isUnread, true);
  assert.equal(createNoseNumbers({ orders: {}, wallClock: {}, hasShips: false }).of('x').isUnread, false);
});
