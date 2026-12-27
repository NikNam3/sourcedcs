// A jet on the launch list and on its way out (state page machine O; docs/adr/0220; carrier backend 2, Task 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, twoShips, cat, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { flightsToMake } = require('../src/flight/ship-aircraft/link-due.js');
const { suggestFor } = require('../src/flight/suggest/index.js');

const [HANDLER, PRIFLY, DEP] = ['CV_HANDLER', 'CV_PRIFLY', 'CV_DEP'];
const MIN = 60_000;
const ok = (out) => { assert.ok(out.item, JSON.stringify(out)); return out; };
const say = (k, hat, id, ...texts) => texts.forEach(t => ok(k.type(hat, id, t)));
const launch = (k, id) => k.jetNow(id).facts.launch;
const window = (k, kind, event, ship = SHIP) => { ok(k.as(ship === SHIP ? 'CV_BRIDGE' : 'CV_BRIDGE_71', ship, 'airPlan', 'add', { kind, ...(event ? { event } : {}) })); };

test('listed, planned, up, told: the words of the handler and the Air Boss', () => {
  const k = shipKit();
  const id = k.jet({ side: '405' });
  say(k, HANDLER, id, 'LIST', 'EVT 4', 'ORD 3 CAT 2');
  say(k, PRIFLY, id, 'UP');
  say(k, HANDLER, id, 'TAXI');
  assert.deepEqual(launch(k, id), { ...launch(k, id), state: 'UP_AND_READY', values: { event: 4, order: 3, catapult: cat(2), told: true, hold: false, offAt: null, byHand: null } });
  say(k, HANDLER, id, 'CAT 1');
  assert.equal(launch(k, id).values.told, false, 'another catapult has to be said again');
  say(k, HANDLER, id, 'DOWN');
  assert.deepEqual([launch(k, id).state, launch(k, id).values.catapult, launch(k, id).values.event], ['LISTED', null, 4]);
  say(k, HANDLER, id, 'X LIST');
  assert.equal(launch(k, id).state, 'NONE');
  say(k, HANDLER, id, 'EVT 5');
  assert.deepEqual([launch(k, id).state, launch(k, id).values.event], ['LISTED', 5], 'a plan lists it');
});

test('TAXI needs a catapult and no HOLD; HOLD is the Air Boss\'s', () => {
  const k = shipKit();
  const id = k.jet({});
  say(k, HANDLER, id, 'LIST');
  const refused = (hat, text) => k.type(hat, id, text).refusal;
  assert.equal(refused(HANDLER, 'TAXI'), 'BAD_TRANSITION');
  say(k, HANDLER, id, 'CAT 1');
  assert.equal(refused(HANDLER, 'HOLD'), 'NOT_WRITER');
  say(k, PRIFLY, id, 'HOLD');
  assert.equal(refused(HANDLER, 'TAXI'), 'BAD_TRANSITION');
  say(k, PRIFLY, id, 'X HOLD');
  say(k, HANDLER, id, 'TAXI');
  assert.equal(refused(HANDLER, 'TAXI'), 'BAD_TRANSITION');
});

test('a catapult is one of its own ship; while others land, one clear of the landing area', () => {
  const k = shipKit({ files: twoShips() });
  const id = k.jet({});
  assert.equal(k.type(HANDLER, id, 'CAT 5').refusal, 'BAD_ARGS');
  assert.equal(k.as(HANDLER, id, 'launch', 'plan', { catapult: 'CVN71/CAT1' }).refusal, 'BAD_ARGS');
  assert.equal(k.type('CV_HANDLER_71', id, 'CAT 1').refusal, 'NOT_WRITER');
  say(k, HANDLER, id, 'CAT 3');
  const other = k.jet({});
  say(k, HANDLER, other, 'EVT 1 CAT 3');
  window(k, 'BOTH', 2);
  assert.deepEqual([launch(k, id).values.event, launch(k, id).values.catapult], [2, null], 'it goes in that one, not from there');
  assert.equal(k.type(HANDLER, other, 'EVT 2').refusal, 'CATAPULT_NOT_CLEAR');
  say(k, HANDLER, id, 'CAT 1');
  assert.equal(k.type(HANDLER, id, 'CAT 4').refusal, 'CATAPULT_NOT_CLEAR');
});

test('one in the air is not listed', () => {
  const k = shipKit();
  const id = k.jet({ flightId: k.fly('DAGGER11') });
  assert.equal(k.type(HANDLER, id, 'LIST').refusal, 'BAD_TRANSITION');
});

test('off the deck: believed from every state, and the flight is airborne with the first of two', () => {
  for (const words of [[], ['LIST'], ['LIST', 'CAT 1', 'TAXI']]) {
    const k = shipKit({ now: 5 * MIN });
    const f = k.fly('DAGGER11', { airborne: false });
    const [id, wing] = [k.jet({ side: '1', flightId: f }), k.jet({ side: '2', flightId: f })];
    say(k, HANDLER, wing, 'LIST');
    say(k, HANDLER, id, ...words);
    ok(k.event(id, 'launch', 'off'));
    assert.deepEqual([launch(k, id).state, launch(k, id).values.offAt, k.fact(f, 'surface').state], ['LAUNCHED', 5 * MIN, 'AIRBORNE']);
    assert.equal(launch(k, wing).state, 'LISTED');
    ok(k.event(wing, 'launch', 'off'));
    assert.equal(k.fact(f, 'surface').state, 'AIRBORNE');
  }
});

test('the second of two still stands on deck when the first has gone', () => {
  const k = shipKit({ files: twoShips() });
  const f = k.fly('DAGGER11', { airborne: false });
  const [lead, wing] = [k.jet({ side: '1', flightId: f }), k.jet({ side: '2', flightId: f })];
  ok(k.asFlight(PRIFLY, f, 'control', 'take'));
  ok(k.event(lead, 'launch', 'off'));
  assert.equal(k.type('CV_MARSHAL', wing, 'CKIN').refusal, 'BAD_TRANSITION');
  k.hand(f, 'CV_DEP_71');
  assert.deepEqual([k.jetNow(lead).life.reason, k.jetNow(wing).life.state, k.jetNow(wing).flightId], ['LEFT', 'ACTIVE', null], 'the flight went without it');
  say(k, HANDLER, wing, 'LIST');
});

test('a window ends whatever the next one is called; no event has three digits', () => {
  const k = shipKit();
  window(k, 'LAUNCH', 5);
  assert.equal(k.type('CV_BRIDGE', SHIP, 'WIN LAUNCH 0100 10M E100').refusal, 'BAD_ARGS');
  const [with5, without] = [k.jet({}), k.jet({})];
  say(k, HANDLER, with5, 'EVT 5');
  say(k, HANDLER, without, 'CAT 1');
  ok(k.event(SHIP, 'airPlan', 'open', { window: 'W1' }));
  ok(k.event(SHIP, 'airPlan', 'done', { window: 'W1' }));
  assert.deepEqual([launch(k, with5).values.event, launch(k, without).values.catapult], [null, null], 'the second joined event 5 when it was listed, and did not go');
});

test('its place in the order may change while its catapult is not clear', () => {
  const k = shipKit();
  const id = k.jet({});
  say(k, HANDLER, id, 'CAT 3');
  window(k, 'BOTH');
  ok(k.event(SHIP, 'airPlan', 'open', { window: 'W1' }));
  say(k, HANDLER, id, 'ORD 2');
});

test('the reports of the departure: popeye, on top, kilo; then somebody else has it', () => {
  const k = shipKit({ files: twoShips() });
  const f = k.fly('DAGGER11', { airborne: false });
  const id = k.jet({ flightId: f });
  ok(k.asFlight(PRIFLY, f, 'control', 'take'));
  ok(k.event(id, 'launch', 'off'));
  k.hand(f, DEP);
  assert.equal(launch(k, id).state, 'LAUNCHED', 'still hers');
  assert.equal(k.type(PRIFLY, id, 'POPEYE').refusal, 'NOT_WRITER');
  say(k, DEP, id, 'POPEYE', 'ONTOP', 'KILO');
  const flight = k.fact(f, 'control');
  ok(k.event(f, 'control', 'agree', { receiving: { outside: 'CENTER' }, route: null, trigger: null }));
  assert.notDeepEqual(k.fact(f, 'control'), flight);
  assert.equal(k.fact(f, 'control').state, 'NONE');
  assert.deepEqual([launch(k, id).state, launch(k, id).values.offAt, k.jetNow(id).life.state, k.jetNow(id).flightId], ['NONE', 0, 'ACTIVE', f]);
});

test('without an event it joins the next launch: when that is planned, or when it is listed after that', () => {
  const k = shipKit(), event = (id) => launch(k, id).values.event;
  const [first, own, off] = [k.jet({}), k.jet({}), k.jet({})];
  say(k, HANDLER, first, 'LIST', 'ORD 2 CAT 2', 'TAXI');
  say(k, HANDLER, own, 'EVT 7');
  say(k, HANDLER, off, 'LIST', 'X LIST');
  window(k, 'RECOVERY', 3);
  assert.equal(event(first), null, 'nobody launches in that one');
  window(k, 'LAUNCH', 4);
  assert.deepEqual(launch(k, first).values, { event: 4, order: 2, catapult: cat(2), told: true, hold: false, offAt: null, byHand: null });
  assert.deepEqual([event(own), launch(k, off).state, event(off)], [7, 'NONE', null], 'what HANDLER said stays');
  say(k, HANDLER, off, 'LIST');
  assert.equal(event(off), 4);
});

test('a launch nobody numbered is the next event: who is listed goes in that one, and in the one after when it is over', () => {
  const k = shipKit(), id = k.jet({});
  say(k, HANDLER, id, 'LIST');
  window(k, 'LAUNCH');
  ok(k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind: 'LAUNCH', event: 2, startAt: 60 * MIN }));
  assert.equal(launch(k, id).values.event, 1);
  ok(k.event(SHIP, 'airPlan', 'open', { window: 'W1' }));
  ok(k.event(SHIP, 'airPlan', 'done', { window: 'W1' }));
  assert.equal(launch(k, id).values.event, 2);
});

test('from the catapult on Departure has it, in Case I too; one nobody has, or somebody ashore, stays so', () => {
  const k = shipKit({ files: twoShips() });
  const launched = (hat, i) => {
    const f = k.fly(`DAGGER${i + 1}1`, { airborne: false }), id = k.jet({ flightId: f });
    if (hat) ok(k.asFlight(hat, f, 'control', 'take'));
    ok(k.event(id, 'launch', 'off'));
    return [k.fact(f, 'control').state, k.fact(f, 'control').values.holder];
  };
  assert.deepEqual([PRIFLY, DEP, null, 'CV_PRIFLY_71'].map(launched), [['HELD', DEP], ['HELD', DEP], ['NONE', null], ['HELD', 'CV_PRIFLY_71']]);
});

test('its window is over and it still stands there: in the next launch, the last', () => {
  const k = shipKit();
  window(k, 'LAUNCH', 1);
  ok(k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind: 'LAUNCH', event: 2, startAt: 60 * MIN }));
  const [late, off, other] = [k.jet({}), k.jet({}), k.jet({})];
  say(k, HANDLER, late, 'EVT 1', 'ORD 2', 'CAT 2', 'TAXI');
  say(k, HANDLER, off, 'EVT 1');
  say(k, HANDLER, other, 'EVT 3 ORD 1');
  ok(k.event(SHIP, 'airPlan', 'open', { window: 'W1' }));
  ok(k.event(off, 'launch', 'off'));
  ok(k.event(SHIP, 'airPlan', 'done', { window: 'W1' }));
  assert.deepEqual(launch(k, late).values, { event: 2, order: null, catapult: null, told: false, hold: false, offAt: null, byHand: null });
  assert.deepEqual([launch(k, other).values.event, launch(k, off).values.event], [3, 1]);
});

test('a flight for a jet on the list that has none: DCS\'s callsign, else its side number, never one that flies', () => {
  const units = { 71: { callsign: 'Dagger11', type: 'FA-18C_hornet', group: null } };
  const k = shipKit({ units });
  const [named, numbered, nameless] = [k.jet({ unit: 71, side: '405' }), k.jet({ side: '406', type: 'F-14B' }), k.jet({})];
  for (const id of [named, numbered, nameless]) say(k, HANDLER, id, 'LIST');
  const spec = (shipAircraft, callsign, type) => ({ callsign, rules: 'VFR', holder: DEP, airborne: false, shipAircraft, aircraft: { type, military: true } });
  assert.deepEqual(flightsToMake(k.world(), k.lookups), [spec(named, 'DAGGER11', null), spec(numbered, '406', 'F-14B')]);
  for (const create of flightsToMake(k.world(), k.lookups)) ok(k.apply({ source: 'world', create }));
  assert.deepEqual(flightsToMake(k.world(), k.lookups), []);
  const c = shipKit({ units });
  c.fly('DAGGER11');
  say(c, HANDLER, c.jet({ unit: 71 }), 'LIST');
  assert.deepEqual(flightsToMake(c.world(), c.lookups), []);
});

test('in Case III it is IFR, and Departure\'s as in every Case', () => {
  const k = shipKit();
  say(k, PRIFLY, SHIP, 'CASE 3', 'LCASE 3');
  say(k, HANDLER, k.jet({ side: '405' }), 'LIST');
  const [f] = flightsToMake(k.world(), k.lookups);
  assert.deepEqual([f.rules, f.holder], ['IFR', DEP]);
});

test('its flight is dropped while it stands on the list: off the list, or a new one would be made at once', () => {
  const k = shipKit();
  const f = k.fly('DAGGER11', { airborne: false });
  const id = k.jet({ flightId: f });
  say(k, HANDLER, id, 'LIST');
  ok(k.apply({ source: 'world', end: { subjectId: f, reason: 'NO_PARTY' } }));
  assert.deepEqual([launch(k, id).state, k.jetNow(id).flightId, k.jetNow(id).life.state], ['NONE', null, 'ACTIVE']);
});

test('offered to each what may be said now', () => {
  const k = shipKit();
  const id = k.jet({ side: '405' });
  const offered = (hat) => suggestFor(k.world(), id, hat, [hat], k.ctx()).map(s => s.text);
  assert.deepEqual(offered(HANDLER), ['LIST', 'EVT ', 'ORD ', 'CAT 1', 'CAT 2', 'CAT 3', 'CAT 4', 'SIDE ']);
  assert.deepEqual(offered(DEP), []);
  say(k, HANDLER, id, 'CAT 1');
  assert.deepEqual(offered(PRIFLY).filter(w => ['UP', 'HOLD', 'TAXI'].includes(w)), ['UP', 'HOLD']);
  assert.ok(offered(HANDLER).includes('TAXI') && !offered(HANDLER).includes('CAT 1'));
});
