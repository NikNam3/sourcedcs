/* The cold jets as DCS shows them, and the pilots among them (flight-runtime/ships/deck/, flight/ship/{deck-launch,deck-view}.js; ADR 0227): the real store,
   measuring and queue of orders over a fake DCS. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { steerKit, SHIP } from './helpers/ship-steer.mjs';
import { deckFile, steeredFile, WING } from './helpers/ship-kit.mjs';
import { deckJet } from './helpers/ship-sea.mjs';

const require = createRequire(import.meta.url);
const { createFakeDeck } = require('./helpers/fake-dcs-deck.js');
const { deckView } = require('../src/flight/ship/deck-view.js');

const MIN = 60_000, HANDLER = 'CV_HANDLER', HORNET = 'FA-18C_hornet';

function kit(more = {}) {
  const deck = createFakeDeck();
  const k = steerKit({ sky: deck, files: [deckFile(more, steeredFile({ orders: true }))] });
  const at = (f, r) => deckJet({ ...k.her(), courseDeg: k.her().headingDeg }, f, r);
  return Object.assign(k, { deck, jets: () => k.fact('deckJets').values.jets, side: (s) => k.jets()[s], view: () => deckView(k.store.world(), SHIP, k.lookupsFor(), k.t.now), pilots: new Map(),
    records: () => Object.values(k.store.world().shipAircraft).filter(a => a.life.state === 'ACTIVE'), recordOf: (unit) => k.records().find(a => a.unit === unit),
    onSecond: () => { for (const [unit, [f, r, more2]] of k.pilots) k.put(unit, at(f, r), { type: HORNET, ...more2 }); },
    names: () => [...deck.objects.keys()].map(n => n.replace(`CRCDECK-${SHIP}-`, '')).sort(),
    standing: () => Object.keys(k.jets()).filter(s => k.side(s).state === 'STANDING').sort() });
}

test('at first everything is there at once, and nothing is ordered while nothing changes', async () => {
  const k = kit().start();
  await k.sec(15);
  assert.equal(k.names().length, 13);
  assert.deepEqual(k.names(), k.standing());
  assert.deepEqual(k.deck.orders, ['look', 'work']);
  assert.equal(k.deck.objects.get(`CRCDECK-${SHIP}-403`).shown, HORNET);
  await k.min(3);
  assert.deepEqual(k.deck.orders, ['look', 'work']);
});

test('a tow: gone when it begins, there when it is over; what goes is taken away before what comes is put', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  await k.sec(15);
  k.type(HANDLER, SHIP, 'TOW 403 BS1');
  await k.sec(4);
  assert.ok(!k.names().includes('403'));
  await k.min(4);
  assert.equal(k.deck.objects.get(`CRCDECK-${SHIP}-403`).f, 146.4);
  k.type(HANDLER, SHIP, 'RESPOT RECOVERY');
  const at = k.deck.orders.length;
  await k.min(12);
  assert.deepEqual(k.names(), k.standing());
  assert.ok((k.deck.orders.length - at) / 12 < 60 / 5, 'never more than one change in five seconds');
});

test('after a restart nothing is put twice; what somebody took away comes back', async () => {
  const k = kit().start();
  await k.sec(15);
  k.start();
  await k.sec(15);
  assert.deepEqual(k.deck.orders, ['look', 'work', 'look']);
  k.deck.objects.delete(`CRCDECK-${SHIP}-403`);
  await k.min(6);
  assert.ok(k.names().includes('403'));
});

test('DCS refuses or is away: it is asked again, later', async () => {
  const k = kit().start();
  k.deck.why = 'NO_SHIP';
  await k.sec(50);
  assert.ok(k.deck.orders.length >= 1 && k.deck.orders.length <= 3, String(k.deck.orders));
  k.deck.why = null;
  await k.min(1);
  assert.deepEqual(k.names(), k.standing());
});

test('an elevator is called down and up, once each; without the mod the jet is only gone', async () => {
  for (const hasMod of [true, false]) {
    const k = kit().start();
    k.deck.hasMod = hasMod;
    k.type(HANDLER, SHIP, 'DECK HAND');
    await k.sec(15);
    for (const side of k.standing().filter(s => s !== '403')) k.type(HANDLER, SHIP, `AWAY ${side}`);
    k.type(HANDLER, SHIP, 'LOWER 403');
    await k.min(5);
    assert.equal(k.side('403').state, 'HANGAR');
    assert.deepEqual(k.deck.lifts.map(l => l[1]), hasMod ? [true, false] : []);
    assert.deepEqual(k.names(), []);
  }
});

test('a pilot appears: a jet of the wing is his, he is on the list, gets a catapult and TAXI when the launch is on', async () => {
  const k = kit().start();
  await k.min(1);
  k.bridge('airPlan', 'add', { kind: 'LAUNCH', startAt: k.t.now + 25 * MIN, minutes: 15, event: 4 });
  k.pilots.set(71, [-11, 34]);
  await k.sec(30);
  assert.equal(Object.values(k.jets()).filter(j => j.state === 'OUT').length, 1);
  assert.deepEqual([k.recordOf(71).facts.launch.state, k.recordOf(71).facts.launch.values.event, k.recordOf(71).facts.launch.values.catapult], ['LISTED', 4, null]);
  assert.deepEqual([k.view().units[0].type, k.view().next.FA18], ['FA18', 6]);
  const id = k.recordOf(71).id;
  assert.equal(k.view().proposed[id], `${SHIP}/CAT3`, 'the nearest');
  k.as('CV_PRIFLY', id, 'launch', 'ready');
  await k.min(20);
  assert.deepEqual([k.recordOf(71).facts.launch.values.catapult, k.recordOf(71).facts.launch.values.told], [`${SHIP}/CAT3`, true]);
  k.pilots.set(71, [58.8, -3.8]);
  await k.sec(5);
  assert.equal(k.recordOf(71).facts.launch.values.catapult, `${SHIP}/CAT2`, 'he took the other one');
  assert.equal(k.view().catapults[2].by, k.recordOf(71).side ?? '');
  k.pilots.delete(71);
  k.gone(71);
  await k.sec(40);
  assert.equal(Object.values(k.jets()).filter(j => j.state === 'OUT').length, 0);
});

test('by hand nothing is given: the system only proposes', async () => {
  const k = kit().start();
  k.type(HANDLER, SHIP, 'DECK HAND');
  k.bridge('airPlan', 'add', { kind: 'LAUNCH', startAt: k.t.now + 3 * MIN, minutes: 15, event: 4 });
  k.pilots.set(71, [-11, 34]);
  await k.sec(60);
  assert.equal(k.recordOf(71).facts.launch.state, 'NONE');
});

test('`orders: false`: nothing is sent, the pilots and the spots are shown; without `deckPlan` there is no view', async () => {
  const k = kit({ orders: false }).start();
  k.pilots.set(71, [-11, 34]);
  await k.min(1);
  assert.deepEqual([k.deck.orders, k.view().isWorked, k.view().units.length, k.view().next.FA18], [[], false, 1, 6]);
  const none = steerKit().start();
  assert.equal(deckView(none.store.world(), SHIP, none.lookupsFor(), 0), null);
});
