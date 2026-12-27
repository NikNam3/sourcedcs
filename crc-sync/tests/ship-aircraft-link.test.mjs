// How an aircraft at a ship and its flight find each other (docs/adr/0220, "linking"; the plan of carrier backend 2): by the DCS
// unit, by hand, a visitor's on its arrival, and the flight made for a jet that has none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, twoShips, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { shipAircraftOf, shipAircraftOfFlight } = require('../src/flight/ship-aircraft/reads.js');
const { linkInputs, flightsToMake } = require('../src/flight/ship-aircraft/link-due.js');
const { suggestFor } = require('../src/flight/suggest/index.js');

const HANDLER = 'CV_HANDLER';
const ok = (out) => { assert.ok(out.item, JSON.stringify(out)); return out; };
const only = (k, flightId) => { const all = shipAircraftOfFlight(k.world(), flightId); assert.equal(all.length, 1); return all[0]; };
const runLinks = (k) => linkInputs(k.world(), k.lookups).map(i => ok(k.apply(i)));

test('the same DCS unit on both: linked, whatever the callsign; and it stays so', () => {
  const k = shipKit();
  const f = k.fly('DAGGER11', { track: '71' });
  const other = k.fly('DAGGER12', { track: 'sim-4' });
  const id = k.jet({ unit: 71, side: '405' });
  assert.equal(runLinks(k).length, 1);
  assert.equal(k.jetNow(id).flightId, f);
  k.bind(f, null);
  k.bind(other, '71');
  assert.deepEqual(linkInputs(k.world(), k.lookups), []);
  assert.equal(k.jetNow(id).flightId, f);
});

test('a flight whose one ship aircraft has no unit gives it the track\'s', () => {
  const k = shipKit();
  const f = k.fly('DAGGER11', { track: '71' });
  const id = k.jet({ side: '405', flightId: f });
  runLinks(k);
  assert.equal(k.jetNow(id).unit, 71);
  const g = k.fly('DAGGER21', { track: '72' });
  k.jet({ side: '406', flightId: g });
  k.jet({ side: '407', flightId: g });
  assert.deepEqual(linkInputs(k.world(), k.lookups), [], 'which of the two is on the track, nobody knows');
});

test('by hand: LINK, X LINK, SIDE, for those who work the ship', () => {
  const k = shipKit();
  const f = k.fly('DAGGER11', {});
  const id = k.jet({});
  ok(k.type(HANDLER, id, 'LINK DAGGER11'));
  ok(k.type(HANDLER, id, 'SIDE 405'));
  assert.deepEqual([k.jetNow(id).flightId, k.jetNow(id).side], [f, '405']);
  ok(k.type('CV_PRIFLY', id, 'X LINK'));
  assert.equal(k.jetNow(id).flightId, null);
  assert.equal(k.type(HANDLER, id, 'LINK NOBODY').refusal, 'UNKNOWN_SUBJECT');
  assert.equal(k.type('CV_DEP', id, 'SIDE 406').refusal, 'NOT_WRITER');
  assert.equal(k.type(HANDLER, id, 'SIDE').refusal, 'BAD_ARGS');
  assert.equal(k.type(HANDLER, id, 'LCH').refusal, 'UNKNOWN_TOKEN');
});

test('a visitor: a Position at the ship takes the flight, and the ship aircraft is there', () => {
  const k = shipKit();
  const f = k.fly('SHELL11', { track: '88', type: 'S-3B Tanker' });
  ok(k.asFlight('CV_MARSHAL', f, 'control', 'take'));
  const a = only(k, f);
  assert.deepEqual([a.ship, a.unit, a.type, a.side], [SHIP, 88, 'S-3B Tanker', null]);
});

test('a visitor: also when the controller makes its record; not for one on the ground, nor twice', () => {
  const k = shipKit();
  const create = (callsign, airborne) => ok(k.apply({ source: 'controller', hat: 'CV_MARSHAL', sessionHats: ['CV_MARSHAL'], create: { callsign, rules: 'IFR', airborne } })).item.cause.subjectId;
  const f = create('HAWK1', true);
  only(k, f);
  assert.deepEqual(shipAircraftOfFlight(k.world(), create('HAWK2', false)), []);
  const g = k.fly('HAWK3', {});
  k.jet({ flightId: g });
  ok(k.asFlight('CV_MARSHAL', g, 'control', 'take'));
  only(k, g);
});

test('a visitor whose unit already stands at the ship without a flight: that one, no second', () => {
  const k = shipKit();
  const id = k.jet({ unit: 88, side: '700' });
  const f = k.fly('SHELL11', { track: '88' });
  ok(k.asFlight('CV_MARSHAL', f, 'control', 'take'));
  assert.equal(only(k, f).id, id);
});

test('a visitor that only passed through is no longer hers when it is handed on; at another ship it is a new one', () => {
  const k = shipKit({ files: twoShips() });
  const f = k.fly('SHELL11', {});
  ok(k.asFlight('CV_MARSHAL', f, 'control', 'take'));
  const { id } = only(k, f);
  k.hand(f, 'CV_MARSHAL_71');
  assert.deepEqual(k.world().shipAircraft[id].life, { state: 'ENDED', reason: 'LEFT' });
  assert.equal(only(k, f).ship, 'CVN71');
  k.hand(f, 'CV_DEP_71');
  assert.equal(only(k, f).life.state, 'ACTIVE');
});

test('a jet on deck keeps its flight when its control moves off the ship', () => {
  const k = shipKit({ files: twoShips() });
  const f = k.fly('DAGGER11', { airborne: false });
  const id = k.jet({ side: '405', flightId: f });
  ok(k.asFlight('CV_PRIFLY', f, 'control', 'take'));
  k.hand(f, 'CV_MARSHAL_71');
  assert.equal(k.jetNow(id).life.state, 'ACTIVE');
});

test('the world makes a flight for one ship aircraft, tied in the same item', () => {
  const k = shipKit();
  const id = k.jet({ side: '405', type: 'FA-18C_hornet' });
  const spec = { callsign: 'dagger11', rules: 'VFR', holder: 'CV_PRIFLY', airborne: false, shipAircraft: id, beacon: '4321' };
  const out = ok(k.apply({ source: 'world', create: spec }));
  const f = k.world().flights[out.item.cause.subjectId];
  assert.deepEqual([f.callsign, f.beacon, f.facts.control.values.holder, f.facts.plan.state, k.jetNow(id).flightId], ['DAGGER11', '4321', 'CV_PRIFLY', 'NONE', f.id]);
  const again = (over) => k.apply({ source: 'world', create: { ...spec, callsign: 'X1', beacon: null, ...over } }).refusal;
  assert.equal(again({}), 'BAD_ARGS', 'it has one');
  assert.equal(again({ shipAircraft: 'sa99' }), 'UNKNOWN_SUBJECT');
  assert.equal(again({ planRef: 'p1' }), 'BAD_ARGS');
});

test('nobody makes a flight for a jet that only stands on deck', () => {
  const k = shipKit();
  k.jet({ side: '405' });
  assert.deepEqual(flightsToMake(k.world(), k.lookups), []);
});

test('offered: the flights at the ship that no ship aircraft flies as, first the one DCS calls it', () => {
  const k = shipKit({ units: { 71: { callsign: 'DAGGER11', type: 'FA-18C_hornet', group: 'DAGGER1' } } });
  k.fly('DAGGER11', { airborne: false });
  const g = k.fly('DAGGER12', { airborne: false });
  ok(k.asFlight('CV_PRIFLY', g, 'control', 'take'));
  k.fly('HAWK1', {});
  const id = k.jet({ unit: 71 });
  const words = suggestFor(k.world(), id, HANDLER, [HANDLER], k.ctx()).map(s => s.text);
  assert.deepEqual(words.filter(w => w.startsWith('LINK')), ['LINK DAGGER11', 'LINK DAGGER12', 'LINK ']);
  assert.ok(words.includes('SIDE '));
});

test('CS: another callsign for its flight, and undone; not one that is in use, nor by those who do not work the ship', () => {
  const k = shipKit();
  const f = k.fly('DODGE11', {}), id = k.jet({ unit: 71, flightId: f });
  k.fly('CHEVY12', {});
  const out = ok(k.type(HANDLER, id, 'CS CHEVY11'));
  assert.equal(k.world().flights[f].callsign, 'CHEVY11');
  assert.deepEqual(out.item.cause, { subjectId: id, kind: 'rename' });
  assert.equal(k.type(HANDLER, id, 'CS CHEVY12').refusal, 'CALLSIGN_IN_USE');
  assert.equal(k.type(HANDLER, id, 'CS 11').refusal, 'BAD_ARGS');
  assert.equal(k.type('CV_DEP', id, 'CS CHEVY13').refusal, 'NOT_WRITER');
  const { undo } = require('../src/flight/engine/undo.js');
  const back = undo(k.world(), out.item, HANDLER, { now: 0, lookups: k.lookups, nextId: () => 'h9999' });
  assert.equal(back.world?.flights[f].callsign, 'DODGE11', JSON.stringify(back.refusal));
});

test('a filed plan with its callsign: on the launch list it flies as that; by CS too, and the flight made for it ends', () => {
  const k = shipKit();
  const file = (callsign, n) => ok(k.apply({ source: 'world', create: { callsign, rules: 'IFR', planRef: `dd1801:${n}`, holder: 'CV_DEP', plan: 'FILED' } })).item.cause.subjectId;
  const plan = file('CHEVY11', 1), made = k.fly('DODGE11', { airborne: false }), id = k.jet({ unit: 71, flightId: made });
  const out = ok(k.type(HANDLER, id, 'CS CHEVY11'));
  assert.deepEqual([k.jetNow(id).flightId, k.world().flights[made].life.state], [plan, 'ENDED']);
  assert.equal(out.item.cause.kind, 'rename');
  assert.match(k.type(HANDLER, id, 'CS CHEVY15').detail, /amend the plan/);
  const other = file('CHEVY12', 2), jet = k.jet({ unit: 72 });
  k.lookups.unit = () => ({ callsign: 'CHEVY12' });
  assert.equal(linkInputs(k.world(), k.lookups).filter(i => i.link.flightId === other).length, 0, 'not before it is on the list');
  ok(k.type(HANDLER, jet, 'LIST'));
  runLinks(k);
  assert.equal(k.jetNow(jet).flightId, other);
  assert.deepEqual(flightsToMake(k.world(), k.lookups), []);
});
