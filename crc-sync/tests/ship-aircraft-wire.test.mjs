// What a ship's controllers are sent of the aircraft at her (carrier backend 2, Task 7; ADR 0220): the records, the flights they fly as,
// what each hat may write and the words to type. Nobody else is sent any of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wireKit } from './helpers/flight-wire-kit.mjs';
import { directoryOf } from './helpers/flight-store-kit.mjs';
import { shipMembers, SHIP } from './helpers/ship-kit.mjs';

const [HANDLER, PRIFLY, MARSHAL] = ['CV_HANDLER', 'CV_PRIFLY', 'CV_MARSHAL'];

function setUp() {
  const directory = directoryOf(['carrier', 'incirlik']);
  const w = wireKit({ directory, over: shipMembers(directory, () => 'STEADY') });
  const ok = (input) => { const out = w.store.apply(input); assert.ok(out.ok, JSON.stringify(out)); return out.item.cause.subjectId; };
  const by = (hat, input) => ok({ source: 'controller', hat, sessionHats: [hat], ...input });
  const flightId = by(PRIFLY, { create: { callsign: 'DAGGER11', rules: 'VFR', airborne: false } });
  const id = by(HANDLER, { shipAircraft: { ship: SHIP, side: '405' } });
  by(HANDLER, { link: { subjectId: id, flightId } });
  return { w, id, flightId, directory, by };
}

const wordsOf = (w, session, hat, subjectId) => w.send(session, 'flight-suggest', { hat, subjectId, text: '' }).ack;

test('a snapshot has her aircraft, their flights, and options for each', () => {
  const { w, id, flightId } = setUp();
  const s = w.session('alice', [HANDLER, MARSHAL]).snapshot;
  assert.deepEqual([s.shipAircraft.map(a => [a.id, a.side, a.flightId, a.mark]), s.records.map(f => f.id)], [[[id, '405', flightId, null]], [flightId]]);
  assert.deepEqual([s.options[id][HANDLER].launch.writable, s.options[id][MARSHAL].launch.writable], [true, false]);
  assert.ok(s.options[flightId][MARSHAL].control);
  assert.deepEqual(s.sections, {});
});

test('the words for each', () => {
  const { w, id, flightId } = setUp();
  const deck = w.session('alice', [HANDLER]);
  const texts = (ack) => JSON.stringify(ack);
  assert.match(texts(wordsOf(w, deck, HANDLER, id)), /LIST/);
  assert.equal(wordsOf(w, deck, HANDLER, flightId).type, 'flight-suggestions');
});

test('Incirlik is sent none of it, nor the words', () => {
  const { w, id, flightId, directory } = setUp();
  const hat = directory.positionsOf('INCIRLIK').find(p => directory.sectionsOf(p).length > 0);
  const field = w.session('bob', [hat]);
  const s = field.snapshot;
  assert.deepEqual([s.shipAircraft, s.records, s.options[id], s.options[flightId], s.places.some(p => p.id.startsWith(SHIP))], [[], [], undefined, undefined, false]);
  assert.doesNotMatch(JSON.stringify(wordsOf(w, field, hat, id)), /LIST|405/);
});

test('one that ended leaves her list, and so does its flight for those who are no party of it', () => {
  const { w, id, flightId } = setUp();
  const deck = w.session('alice', [HANDLER]);
  w.outside.length = 0;
  assert.ok(w.store.apply({ source: 'world', end: { subjectId: id, reason: 'ABOARD' } }).ok);
  const [d] = w.deliver(w.outside).get(deck);
  assert.deepEqual([d.shipAircraft.removed, d.records.removed, d.options[id]], [[id], [flightId], null]);
});
