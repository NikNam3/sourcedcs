// A visitor whose flight never got a radar contact (no transponder, a wrong code), and the jet DCS shows on her final
// (docs/adr/0220, amendment of 2026-12-27; src/flight/ship-aircraft/unlocated.js): on the engine, and with the measuring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, SHIP } from './helpers/ship-kit.mjs';
import { watchKit } from './helpers/ship-watch.mjs';
import { deckJet, finalJet } from './helpers/ship-sea.mjs';

const require = createRequire(import.meta.url);
const { linkInputs, flightsToMake } = require('../src/flight/ship-aircraft/link-due.js');
const { shipAircraftOfFlight } = require('../src/flight/ship-aircraft/reads.js');
const { markOf } = require('../src/flight/ship-aircraft/mark.js');
const { holdsShip } = require('../src/flight/ship/reads.js');
const { shipAircraftShown } = require('../src/flight-runtime/wire/ship-view.js');
const { suggestFor } = require('../src/flight/suggest/index.js');

const MARSHAL = 'CV_MARSHAL';
const PRIFLY = 'CV_PRIFLY';
const NM_S = 118 / 3600;
const ok = (out) => { assert.ok(out.item, JSON.stringify(out)); return out; };
const rec = (k, id) => k.jetNow(id).facts.recovery;
const mark = (k, id) => markOf(k.world(), k.jetNow(id));

/** A visitor sent down that nobody sees on radar; its flight and its ship aircraft. */
function visitor(k, callsign) {
  const f = k.fly(callsign, { type: 'FA-18C_hornet' });
  ok(k.asFlight(MARSHAL, f, 'control', 'take'));
  const [a] = shipAircraftOfFlight(k.world(), f);
  ok(k.as(MARSHAL, a.id, 'recovery', 'checkIn', { fuelLb: 5000 }));
  return { f, id: a.id };
}
const sendDown = (k, id) => ok(k.event(id, 'recovery', 'seen'));
/** A jet on her final that nobody knows. */
function stranger(k, unit) {
  const id = k.jet({ unit });
  sendDown(k, id);
  return id;
}
const caseOne = () => shipKit({ units: { 71: { callsign: 'Dagger71' }, 72: { callsign: 'Hawk1' } } });
const aboard = (k, subjectId) => ok(k.apply({ source: 'world', end: { subjectId, reason: 'ABOARD' } }));

test('while she waits for one she cannot see, a stranger gets no flight; it is marked', () => {
  const k = caseOne();
  const { id } = visitor(k, 'HAWK1');
  const jet = stranger(k, 71);
  assert.deepEqual([flightsToMake(k.world(), k.lookups), mark(k, jet), mark(k, id)], [[], 'UNIDENTIFIED', null]);
  k.bind(k.jetNow(id).flightId, '99');
  assert.deepEqual([flightsToMake(k.world(), k.lookups).map(x => x.callsign), mark(k, jet)], [['DAGGER71'], null], 'she sees HAWK1 elsewhere');
});

test('DCS calls it what the visitor is called: one record, by itself, and the scope knows nothing more', () => {
  const k = caseOne();
  const { f, id } = visitor(k, 'HAWK1');
  const jet = stranger(k, 72);
  const due = linkInputs(k.world(), k.lookups);
  assert.deepEqual(due, [{ source: 'world', link: { subjectId: jet, flightId: f } }]);
  ok(k.apply(due[0]));
  assert.deepEqual([k.jetNow(jet).life.reason, k.jetNow(id).unit, rec(k, id).state, rec(k, id).values.fuelLb], ['IDENTIFIED', 72, 'COMMENCED', 5000]);
  assert.deepEqual([k.world().flights[f].bindings, linkInputs(k.world(), k.lookups), holdsShip(k.world(), SHIP)], [{}, [], [id]]);
});

test('two jets with that callsign, or the visitor is seen elsewhere: not tied', () => {
  const k = shipKit({ units: { 71: { callsign: 'Hawk1' }, 72: { callsign: 'Hawk1' } } });
  const { f } = visitor(k, 'HAWK1');
  stranger(k, 71);
  stranger(k, 72);
  assert.deepEqual(linkInputs(k.world(), k.lookups), []);
  const c = caseOne();
  c.bind(visitor(c, 'HAWK1').f, '99');
  stranger(c, 72);
  assert.deepEqual(linkInputs(c.world(), c.lookups).filter(i => i.link.flightId === f), []);
});

test('LINK by hand joins the two: passes, marks and side number are kept, and it is offered', () => {
  const k = caseOne();
  const { f, id } = visitor(k, 'HAWK1');
  const jet = stranger(k, 71);
  ok(k.event(jet, 'recovery', 'passed', { touched: true }));
  ok(k.as(PRIFLY, jet, 'recovery', 'hook', { up: true }));
  ok(k.type(PRIFLY, jet, 'SIDE 312'));
  ok(k.as(PRIFLY, jet, 'recovery', 'waveOff'));
  const words = suggestFor(k.world(), jet, PRIFLY, [PRIFLY], k.ctx()).map(w => w.text);
  assert.ok(words.includes('LINK HAWK1'), words.join(', '));
  ok(k.type(PRIFLY, jet, 'LINK HAWK1'));
  const { values: v } = rec(k, id);
  assert.deepEqual([v.passes, v.hookUp, v.wavedOff, k.jetNow(id).side, k.jetNow(id).unit], [{ bolter: 1, waveOff: 1, touchAndGo: 0 }, true, true, '312', 71]);
  assert.deepEqual(shipAircraftOfFlight(k.world(), f).map(a => a.id), [id]);
});

test('its code comes at last: joined by the track', () => {
  const k = caseOne();
  const { f, id } = visitor(k, 'HAWK1');
  const jet = stranger(k, 71);
  k.bind(f, '71');
  for (const i of linkInputs(k.world(), k.lookups)) ok(k.apply(i));
  assert.deepEqual([k.jetNow(jet).life.reason, k.jetNow(id).unit], ['IDENTIFIED', 71]);
});

test('a second jet of the same flight is one more of it, not the same one', () => {
  const k = caseOne();
  const { f } = visitor(k, 'HAWK1');
  const [a, b] = [stranger(k, 71), stranger(k, 72)];
  ok(k.type(PRIFLY, a, 'LINK HAWK1'));
  ok(k.type(PRIFLY, b, 'LINK HAWK1'));
  assert.deepEqual(shipAircraftOfFlight(k.world(), f).map(x => x.unit).sort(), [71, 72]);
});

test('a stranger is aboard: the one she waited for is marked and holds her no more', () => {
  const k = caseOne();
  const { id } = visitor(k, 'HAWK1');
  sendDown(k, id);
  const jet = stranger(k, 71);
  assert.deepEqual(holdsShip(k.world(), SHIP), [id, jet]);
  aboard(k, jet);
  assert.deepEqual([holdsShip(k.world(), SHIP), mark(k, id)], [[], 'MAYBE_ABOARD']);
  assert.deepEqual(shipAircraftShown(k.world(), [PRIFLY], k.directory).map(a => [a.id, a.mark]), [[id, 'MAYBE_ABOARD']]);
  k.bind(k.jetNow(id).flightId, '99');
  assert.deepEqual([holdsShip(k.world(), SHIP), mark(k, id)], [[id], null], 'seen after all: it is in the air');
});

test('two she waits for, one stranger aboard: she is still held for one', () => {
  const k = caseOne();
  const [a, b] = [visitor(k, 'HAWK1'), visitor(k, 'HAWK2')];
  [a, b].forEach(x => sendDown(k, x.id));
  aboard(k, stranger(k, 71));
  assert.equal(holdsShip(k.world(), SHIP).length, 1);
  const deck = k.jet({ unit: 71 });
  ok(k.type(PRIFLY, deck, 'LINK HAWK1'));
  aboard(k, a.id);
  assert.deepEqual([holdsShip(k.world(), SHIP), mark(k, b.id)], [[b.id], null], 'it was HAWK1: HAWK2 is still coming');
  aboard(k, stranger(k, 73));
  assert.deepEqual([holdsShip(k.world(), SHIP), mark(k, b.id)], [[], 'MAYBE_ABOARD']);
});

test('two aboard for two: she is free', () => {
  const k = caseOne();
  [visitor(k, 'HAWK1'), visitor(k, 'HAWK2')].forEach(x => sendDown(k, x.id));
  aboard(k, stranger(k, 71));
  aboard(k, stranger(k, 73));
  assert.deepEqual(holdsShip(k.world(), SHIP), []);
});

test('one aboard that she knew, or a jet of hers that stands on deck, changes nothing', () => {
  const k = caseOne();
  const { id } = visitor(k, 'HAWK1');
  sendDown(k, id);
  const other = visitor(k, 'HAWK2');
  k.bind(other.f, '71');
  for (const i of linkInputs(k.world(), k.lookups)) ok(k.apply(i));
  sendDown(k, other.id);
  aboard(k, other.id);
  assert.deepEqual([holdsShip(k.world(), SHIP), mark(k, id)], [[id], null]);
  const deck = k.jet({ unit: 74 });
  ok(k.type(PRIFLY, deck, 'LINK HAWK1'));
  assert.deepEqual([k.jetNow(deck).life.state, k.jetNow(id).unit], ['ACTIVE', null], 'it stood there all the time');
});

test('its code comes on deck, after it landed as a stranger: joined all the same', () => {
  const k = caseOne();
  const { f, id } = visitor(k, 'HAWK1');
  sendDown(k, id);
  aboard(k, stranger(k, 71));
  const deck = k.jet({ unit: 71 });
  k.bind(f, '71');
  for (const i of linkInputs(k.world(), k.lookups)) ok(k.apply(i));
  assert.deepEqual([k.jetNow(deck).life.reason, k.jetNow(id).unit], ['IDENTIFIED', 71]);
});

test('one of two is dropped after a stranger landed: she is held for the other', () => {
  const k = caseOne();
  const [a, b] = [visitor(k, 'HAWK1'), visitor(k, 'HAWK2')];
  [a, b].forEach(x => sendDown(k, x.id));
  aboard(k, stranger(k, 71));
  ok(k.apply({ source: 'controller', hat: PRIFLY, sessionHats: [PRIFLY], end: { subjectId: a.id, reason: 'DROPPED' } }));
  assert.deepEqual([holdsShip(k.world(), SHIP), mark(k, b.id)], [[b.id], null]);
});

/** Two on their way down unseen, and one stranger aboard: it may be either. */
function oneOfTwo() {
  const k = caseOne();
  const [a, b] = [visitor(k, 'HAWK1'), visitor(k, 'HAWK2')];
  [a, b].forEach(x => sendDown(k, x.id));
  aboard(k, stranger(k, 71));
  return { k, a, b };
}

test('its flight is dropped, not the ship aircraft: she is held for the other all the same', () => {
  const { k, a, b } = oneOfTwo();
  ok(k.apply({ source: 'controller', hat: MARSHAL, sessionHats: [MARSHAL], end: { subjectId: a.f, reason: 'DROPPED' } }));
  assert.deepEqual([k.jetNow(a.id).life.state, holdsShip(k.world(), SHIP), mark(k, b.id)], ['ENDED', [b.id], null]);
});

test('one is found in the air, or diverts: the one aboard was the other', () => {
  const { k, a, b } = oneOfTwo();
  ok(k.type(PRIFLY, stranger(k, 73), 'LINK HAWK1'));
  assert.deepEqual([holdsShip(k.world(), SHIP), mark(k, b.id)], [[a.id], 'MAYBE_ABOARD']);
  aboard(k, a.id);
  assert.deepEqual([holdsShip(k.world(), SHIP), mark(k, b.id)], [[], 'MAYBE_ABOARD']);
  const c = oneOfTwo();
  ok(c.k.type(PRIFLY, c.a.id, 'BINGO'));
  assert.deepEqual([holdsShip(c.k.world(), SHIP), mark(c.k, c.b.id)], [[], 'MAYBE_ABOARD']);
});

test('one that only called and came in without a word is marked too, and LINK on deck finds it', () => {
  for (const zone of [false, true]) {
    const k = caseOne();
    const { id } = visitor(k, 'HAWK1');
    if (zone) ok(k.as(PRIFLY, id, 'recovery', 'clearZone'));
    aboard(k, stranger(k, 71));
    assert.deepEqual([mark(k, id), holdsShip(k.world(), SHIP)], ['MAYBE_ABOARD', []]);
    const deck = k.jet({ unit: 71 });
    assert.ok(suggestFor(k.world(), deck, PRIFLY, [PRIFLY], k.ctx()).some(w => w.text === 'LINK HAWK1'));
    ok(k.type(PRIFLY, deck, 'LINK HAWK1'));
    assert.deepEqual([k.jetNow(deck).life.reason, k.jetNow(id).unit, rec(k, id).state], ['IDENTIFIED', 71, 'COMMENCED'], 'it has landed: the measuring says ABOARD next');
  }
});

test('it speaks again on its way: it is not aboard', () => {
  const k = caseOne();
  const { id } = visitor(k, 'HAWK1');
  aboard(k, stranger(k, 71));
  ok(k.as(PRIFLY, id, 'recovery', 'commence'));
  assert.deepEqual([mark(k, id), holdsShip(k.world(), SHIP)], [null, [id]]);
});

// ---- with the measuring

const down = (k, unit, from = 3) => k.run(Math.round((from - 0.15) / NM_S), (i) => k.put(unit, finalJet(k.ship, from - i * NM_S)));
const trap = (k, unit) => { down(k, unit); k.run(5, () => k.put(unit, deckJet(k.ship, -20, -14))); k.run(8, () => k.put(unit, deckJet(k.ship, 100, 28))); };
function expecting(callsign) {
  const k = watchKit().start().run(320);
  k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind: 'RECOVERY', minutes: 5 });
  k.run(2);
  k.as(PRIFLY, SHIP, 'landingArea', 'prepare');
  k.as(PRIFLY, SHIP, 'landingArea', 'ready');
  const f = k.ok({ source: 'controller', hat: MARSHAL, sessionHats: [MARSHAL], create: { callsign, rules: 'IFR', airborne: true } }).cause.subjectId;
  const { id } = k.jets()[0];
  k.as(MARSHAL, id, 'recovery', 'checkIn');
  k.as(PRIFLY, id, 'recovery', 'commence');
  return { k, f, id };
}
const flights = (k) => Object.values(k.store.world().flights).map(x => `${x.callsign} ${x.life.state}`);
const windowNow = (k) => k.fact('airPlan').values.windows.map(w => w.state);

test('the same callsign in DCS: the visitor lands, one record, one flight', () => {
  const { k, f, id } = expecting('DAGGER71');
  trap(k, 71);
  assert.deepEqual([flights(k), k.store.world().flights[f].life.reason, k.store.world().shipAircraft[id].life.reason], [['DAGGER71 ENDED'], 'ABOARD', 'ABOARD']);
  k.run(330);
  assert.deepEqual(windowNow(k), ['DONE']);
});

test('another callsign: no second flight, the ship is not held for ever, and LINK afterwards ends it; also undone', () => {
  const { k, f, id } = expecting('HAWK1');
  trap(k, 71);
  assert.deepEqual(flights(k), ['HAWK1 ACTIVE']);
  k.run(330);
  assert.deepEqual([windowNow(k), k.store.world().shipAircraft[id].facts.recovery.state], [['DONE'], 'COMMENCED']);
  const deck = k.jetOf(71).id;
  k.type(PRIFLY, deck, 'LINK HAWK1');
  assert.equal(k.store.world().shipAircraft[id].unit, 71);
  const undone = k.store.undo(PRIFLY, [PRIFLY], deck);
  assert.ok(undone.ok, JSON.stringify(undone));
  assert.deepEqual([k.store.world().shipAircraft[id].unit, k.jetOf(71).id], [null, deck]);
  k.type(PRIFLY, deck, 'LINK HAWK1');
  k.run(10, () => k.put(71, deckJet(k.ship, 100, 28)));
  assert.deepEqual([k.store.world().flights[f].life.reason, k.fact('landingArea').state, k.jets().length], ['ABOARD', 'CLOSED', 1]);
});

test('LINK on the final: it lands as the visitor', () => {
  const { k, f } = expecting('HAWK1');
  down(k, 71);
  k.type(PRIFLY, k.jetOf(71).id, 'LINK HAWK1');
  k.run(8, () => k.put(71, deckJet(k.ship, -20, -14)));
  assert.deepEqual([flights(k), k.store.world().flights[f].life.reason], [['HAWK1 ENDED'], 'ABOARD']);
});

test('the side number said to the visitor is the jet\'s on deck', () => {
  const { k, id } = expecting('HAWK1');
  k.type(PRIFLY, id, 'SIDE 312');
  down(k, 71);
  k.type(PRIFLY, k.jetOf(71).id, 'LINK HAWK1');
  k.run(8, () => k.put(71, deckJet(k.ship, -20, -14)));
  assert.equal(k.jetOf(71).side, '312');
});
