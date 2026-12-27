// A jet on its way back to the ship (state page machine R; docs/adr/0220; carrier backend 2, Task 4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { holdsShip } = require('../src/flight/ship/reads.js');
const { shipInputs } = require('../src/flight/ship/due.js');
const { flightsToMake } = require('../src/flight/ship-aircraft/link-due.js');
const { suggestFor } = require('../src/flight/suggest/index.js');

const [HANDLER, PRIFLY, STRIKE, MARSHAL, APP] = ['CV_HANDLER', 'CV_PRIFLY', 'CV_STRIKE', 'CV_MARSHAL', 'CV_APP_A'];
const MIN = 60_000;
const T = (h, m) => (h * 60 + m) * MIN;
const ok = (out) => { assert.ok(out.item, JSON.stringify(out)); return out; };
const say = (k, hat, id, ...texts) => texts.forEach(t => ok(k.type(hat, id, t)));
const rec = (k, id) => k.jetNow(id).facts.recovery;
const tick = (k) => { for (const i of shipInputs(k.world(), k.lookups, k.now())) k.apply(i); };

/** A ship in Case `n` whose recovery is open, and a jet of hers in the air that MARSHAL has at `level`. */
function setUp({ n = 3, level = '070', kind = 'RECOVERY', now = T(14, 0) } = {}) {
  const k = shipKit({ now });
  if (n !== 1) say(k, PRIFLY, SHIP, `CASE ${n}`);
  ok(k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind }));
  tick(k); tick(k);
  assert.equal(k.fact(SHIP, 'airPlan').values.windows[0].state, 'OPEN');
  const f = k.fly('DAGGER11', { altFt: 9000 });
  ok(k.asFlight(MARSHAL, f, 'control', 'take'));
  if (level) ok(k.type(MARSHAL, f, level));
  const [id] = Object.keys(k.world().shipAircraft);
  return { k, f, id };
}

test('checked in, a time, established, commenced: it holds the ship', () => {
  const { k, id } = setUp();
  say(k, STRIKE, id, 'SWEET', 'CKIN 5.5');
  assert.deepEqual([rec(k, id).state, rec(k, id).values.friendly, rec(k, id).values.fuelLb], ['CHECKED_IN', true, 5500]);
  say(k, MARSHAL, id, 'EAT 26 B');
  assert.deepEqual([rec(k, id).values.approachAt, rec(k, id).values.approachCase, rec(k, id).values.approach], [T(14, 26), 3, 'B']);
  say(k, MARSHAL, id, 'ESTB 4.1');
  say(k, MARSHAL, id, 'EAT 1431');
  assert.deepEqual([rec(k, id).state, rec(k, id).values.approachAt, rec(k, id).values.approach], ['ESTABLISHED', T(14, 31), 'B']);
  assert.deepEqual(holdsShip(k.world(), SHIP), []);
  say(k, APP, id, 'COMM');
  assert.deepEqual(holdsShip(k.world(), SHIP), [id]);
});

test('EAT is the next such minute; one that is no time is refused', () => {
  const { k, id } = setUp({ now: T(14, 50) });
  assert.equal(k.type(MARSHAL, id, 'CKIN 5.55').refusal, 'UNKNOWN_TOKEN');
  say(k, MARSHAL, id, 'CKIN', 'EAT 05');
  assert.equal(rec(k, id).values.approachAt, T(15, 5));
  say(k, MARSHAL, id, 'EAT 1505'); // it is late: Marshal names the approach after its time has passed
  k.at(T(15, 7));
  say(k, MARSHAL, id, 'EAT 1505 A');
  assert.deepEqual([rec(k, id).values.approachAt, rec(k, id).values.approach], [T(15, 5), 'A']);
  assert.equal(k.type(MARSHAL, id, 'EAT 1504').detail, 'the approach time has passed');
  k.at(T(14, 50));
  for (const text of ['EAT', 'EAT 61', 'EAT 2561', 'EAT 26 C', 'EAT 26 A B', 'FUEL', 'FUEL LOW', 'COMM NOW']) assert.match(k.type(MARSHAL, id, text).refusal, /^(BAD_ARGS|UNKNOWN_TOKEN)$/, text);
});

test('no approach time without an altitude: 6,000 ft, in Case I 2,000 ft', () => {
  for (const [n, low, enough] of [[3, '050', '060'], [1, '010', '020']]) {
    const { k, f, id } = setUp({ n, level: null });
    say(k, MARSHAL, id, 'CKIN');
    assert.equal(k.type(MARSHAL, id, 'EAT 26').refusal, 'NO_MARSHAL_ALTITUDE');
    ok(k.type(MARSHAL, f, low));
    assert.equal(k.type(MARSHAL, id, 'EAT 26').refusal, 'NO_MARSHAL_ALTITUDE');
    ok(k.type(MARSHAL, f, enough));
    say(k, MARSHAL, id, 'EAT 26');
  }
});

test('no approach without a time in Case III, nor in a window that closes; in Case I none is needed', () => {
  const { k, id } = setUp();
  say(k, MARSHAL, id, 'CKIN');
  assert.equal(k.type(MARSHAL, id, 'COMM').refusal, 'NO_APPROACH_TIME');
  say(k, MARSHAL, id, 'EAT 26');
  ok(k.event(SHIP, 'airPlan', 'finish', { window: 'W1' }));
  assert.equal(k.type(MARSHAL, id, 'COMM').refusal, 'RECOVERY_CLOSING');
  const one = setUp({ n: 1 });
  say(one.k, MARSHAL, one.id, 'CKIN', 'COMM');
  assert.equal(one.k.fact(one.f, 'pattern').state, 'INBOUND');
});

test('seen in the pattern or on final: believed from every state, and it holds the ship', () => {
  for (const words of [[], ['CKIN'], ['CKIN', 'ESTB']]) {
    const { k, id } = setUp();
    say(k, MARSHAL, id, ...words);
    ok(k.event(id, 'recovery', 'seen'));
    assert.deepEqual(holdsShip(k.world(), SHIP), [id]);
    assert.equal(k.event(id, 'recovery', 'seen').refusal, 'BAD_TRANSITION');
  }
});

test('passes: bolter, wave off, touch and go; one the Air Boss waved off counts once', () => {
  const { k, f, id } = setUp();
  ok(k.event(id, 'recovery', 'seen'));
  const pass = (touched) => ok(k.event(id, 'recovery', 'passed', { touched }));
  pass(true);
  assert.equal(k.fact(f, 'pattern').state, 'GO_AROUND');
  pass(false);
  say(k, PRIFLY, id, 'WO');
  assert.equal(k.type(PRIFLY, id, 'WO').refusal, 'BAD_TRANSITION');
  pass(false);
  say(k, PRIFLY, id, 'HOOKUP');
  pass(true);
  assert.deepEqual(rec(k, id).values.passes, { bolter: 1, waveOff: 2, touchAndGo: 1 });
  assert.equal(rec(k, id).state, 'COMMENCED');
  say(k, PRIFLY, id, 'WO');
  ok(k.event(id, 'recovery', 'seen'));
  pass(false);
  assert.equal(rec(k, id).values.passes.waveOff, 4, 'it came round without passing the deck');
});

test('one with its hook up does not hold a ship whose window is over', () => {
  const { k, id } = setUp();
  ok(k.event(id, 'recovery', 'seen'));
  say(k, PRIFLY, id, 'HOOKUP');
  ok(k.event(SHIP, 'airPlan', 'finish', { window: 'W1' }));
  assert.deepEqual(holdsShip(k.world(), SHIP), [id]);
  ok(k.event(id, 'recovery', 'passed', { touched: true }));
  assert.deepEqual([rec(k, id).state, holdsShip(k.world(), SHIP)], ['CHECKED_IN', []]);
});

test('back up: SPIN and ZONE by eye only, X COMM to the stack with a new time', () => {
  const { k, f, id } = setUp({ n: 1 });
  say(k, PRIFLY, id, 'ZONE');
  assert.deepEqual([rec(k, id).state, rec(k, id).values.zone], ['ESTABLISHED', true]);
  say(k, PRIFLY, id, 'COMM', 'SPIN');
  assert.deepEqual([rec(k, id).state, rec(k, id).values.zone, k.fact(f, 'pattern').state], ['ESTABLISHED', false, 'NONE']);
  const c3 = setUp();
  say(c3.k, MARSHAL, c3.id, 'CKIN', 'EAT 26', 'COMM');
  assert.equal(c3.k.type(PRIFLY, c3.id, 'SPIN').refusal, 'BAD_TRANSITION');
  say(c3.k, APP, c3.id, 'X COMM');
  assert.deepEqual([rec(c3.k, c3.id).state, rec(c3.k, c3.id).values.approachAt], ['CHECKED_IN', null]);
});

test('the Case changes: the old place stands until a new one is given, and then it is not there yet', () => {
  const { k, id } = setUp({ n: 2 });
  say(k, MARSHAL, id, 'CKIN', 'EAT 26', 'ESTB');
  say(k, PRIFLY, SHIP, 'CASE 3');
  assert.deepEqual([rec(k, id).state, rec(k, id).values.approachCase], ['ESTABLISHED', 2]);
  say(k, MARSHAL, id, 'EAT 31');
  assert.deepEqual([rec(k, id).state, rec(k, id).values.approachCase], ['CHECKED_IN', 3]);
});

test('a Delta: one still above 7,000 ft goes back to hold, one below comes down', () => {
  const { k, id } = setUp();
  const g = k.fly('DAGGER21', { altFt: 5000 });
  ok(k.asFlight(MARSHAL, g, 'control', 'take'));
  const low = Object.keys(k.world().shipAircraft).find(x => x !== id);
  for (const x of [id, low]) ok(k.event(x, 'recovery', 'seen'));
  say(k, MARSHAL, SHIP, 'DELTA 6');
  assert.deepEqual([rec(k, id).state, rec(k, low).state], ['CHECKED_IN', 'COMMENCED']);
});

test('aboard: the ship aircraft and its flight are over, the landing area is foul for a moment', () => {
  const { k, f, id } = setUp();
  say(k, PRIFLY, SHIP, 'PREP', 'RDY');
  ok(k.event(id, 'recovery', 'seen'));
  ok(k.apply({ source: 'world', end: { subjectId: id, reason: 'ABOARD' } }));
  assert.deepEqual([k.jetNow(id).life.reason, k.world().flights[f].life.reason, k.fact(f, 'surface').state], ['ABOARD', 'ABOARD', 'LANDED']);
  assert.deepEqual([k.fact(SHIP, 'landingArea').state, k.fact(SHIP, 'landingArea').values.why, holdsShip(k.world(), SHIP)], ['FOUL', 'LANDING', []]);
});

test('two on one flight: it is over with the second', () => {
  const { k, f, id } = setUp();
  const wing = k.jet({ side: '406', flightId: f });
  for (const x of [id, wing]) ok(k.event(x, 'recovery', 'seen'));
  ok(k.apply({ source: 'world', end: { subjectId: id, reason: 'ABOARD' } }));
  assert.deepEqual([k.world().flights[f].life.state, k.fact(f, 'surface').state], ['ACTIVE', 'AIRBORNE']);
  ok(k.apply({ source: 'world', end: { subjectId: wing, reason: 'ABOARD' } }));
  assert.equal(k.world().flights[f].life.reason, 'ABOARD');
});

test('AGAIN: it lands and stands on the launch list, the same two records; off again it comes back with a clean sheet', () => {
  const { k, f, id } = setUp({ kind: 'BOTH' });
  ok(k.event(id, 'recovery', 'seen'));
  say(k, PRIFLY, id, 'AGAIN');
  ok(k.apply({ source: 'world', end: { subjectId: id, reason: 'ABOARD' } }));
  assert.deepEqual([k.jetNow(id).life.state, k.jetNow(id).facts.launch.state, rec(k, id).state, rec(k, id).values.again], ['ACTIVE', 'LISTED', 'NONE', false]);
  assert.deepEqual([k.world().flights[f].life.state, k.fact(f, 'surface').state], ['ACTIVE', 'LANDED']);
  assert.equal(k.type(HANDLER, id, 'CAT 3').refusal, 'CATAPULT_NOT_CLEAR');
  say(k, HANDLER, id, 'CAT 1');
  ok(k.event(id, 'launch', 'off'));
  assert.equal(k.fact(f, 'surface').state, 'AIRBORNE');
  ok(k.event(id, 'recovery', 'seen'));
  assert.deepEqual([k.jetNow(id).facts.launch.state, rec(k, id).state], ['NONE', 'COMMENCED'], 'never out and back at once');
});

test('BINGO: it goes to its divert field, its flight goes on', () => {
  const { k, f, id } = setUp();
  ok(k.event(id, 'recovery', 'seen'));
  assert.equal(k.type(HANDLER, id, 'BINGO').refusal, 'NOT_WRITER');
  say(k, APP, id, 'BINGO');
  assert.deepEqual([k.jetNow(id).life.reason, k.world().flights[f].life.state, holdsShip(k.world(), SHIP)], ['DIVERTED', 'ACTIVE', []]);
  assert.equal(k.type(PRIFLY, k.jet({}), 'BINGO').refusal, 'BAD_TRANSITION');
});

test('two on one flight with times of their own: the one on the track keeps it, the other gets a flight', () => {
  const { k, f, id } = setUp();
  ok(k.apply({ source: 'world', link: { subjectId: id, unit: 71 } }));
  k.bind(f, '71');
  const wing = k.jet({ side: '406', flightId: f });
  for (const x of [id, wing]) say(k, MARSHAL, x, 'CKIN', 'EAT 26');
  assert.equal(k.jetNow(wing).flightId, f, 'one time between them: one flight');
  say(k, MARSHAL, wing, 'EAT 28');
  assert.deepEqual([k.jetNow(id).flightId, k.jetNow(wing).flightId], [f, null]);
  assert.deepEqual(flightsToMake(k.world(), k.lookups), [{ callsign: '406', rules: 'IFR', holder: MARSHAL, airborne: true, shipAircraft: wing, aircraft: { type: null, military: true } }]);
});

test('two times while the flight has no track: the one that was given its own time leaves', () => {
  const { k, f, id } = setUp();
  ok(k.apply({ source: 'world', link: { subjectId: id, unit: 71 } }));
  const wing = k.jet({ side: '406', unit: 72, flightId: f });
  for (const x of [id, wing]) say(k, MARSHAL, x, 'CKIN');
  say(k, MARSHAL, id, 'EAT 26');
  say(k, MARSHAL, wing, 'EAT 28');
  assert.deepEqual([k.jetNow(id).flightId, k.jetNow(wing).flightId], [f, null]);
});

test('sent away or dropped: not back with the next handoff on the ship, and out of the pattern', () => {
  for (const [hat, leave] of [[APP, (k, id) => k.type(APP, id, 'BINGO')],
    [MARSHAL, (k, id) => k.apply({ source: 'controller', hat: MARSHAL, sessionHats: [MARSHAL], end: { subjectId: id, reason: 'DROPPED' } })]]) {
    const { k, f, id } = setUp({ n: 1 });
    ok(k.event(id, 'recovery', 'seen'));
    say(k, PRIFLY, id, 'WO');
    ok(leave(k, id));
    assert.equal(k.fact(f, 'pattern').state, 'NONE', hat);
    k.hand(f, PRIFLY);
    assert.equal(Object.values(k.world().shipAircraft).filter(a => a.life.state === 'ACTIVE').length, 0, hat);
  }
});

test('seen flying though nobody saw it leave: its flight is airborne', () => {
  const k = shipKit();
  const f = k.fly('DAGGER11', { airborne: false });
  const id = k.jet({ flightId: f });
  ok(k.event(id, 'recovery', 'seen'));
  assert.equal(k.fact(f, 'surface').state, 'AIRBORNE');
});

test('the Air Boss has the pattern of a flight at her ship, another tower has not', () => {
  const { k, f } = setUp({ n: 1 });
  assert.equal(k.type(MARSHAL, f, 'DOWNWIND').refusal, 'NOT_WRITER');
  ok(k.type(PRIFLY, f, 'DOWNWIND'));
  const other = k.fly('HAWK1');
  assert.equal(k.type(PRIFLY, other, 'DOWNWIND').refusal, 'NOT_WRITER');
});

test('one on deck does not check in; offered is what may be said now', () => {
  const { k, id } = setUp();
  assert.equal(k.type(MARSHAL, k.jet({ side: '1' }), 'CKIN').refusal, 'BAD_TRANSITION');
  const offered = (hat) => suggestFor(k.world(), id, hat, [hat], k.ctx()).map(s => s.text);
  assert.ok(offered(MARSHAL).includes('CKIN') && !offered(MARSHAL).includes('ESTB'));
  say(k, MARSHAL, id, 'CKIN');
  assert.deepEqual(offered(MARSHAL).filter(w => ['EAT ', 'ESTB', 'COMM', 'WO', 'BINGO'].includes(w)), ['EAT ', 'ESTB', 'BINGO']);
});
