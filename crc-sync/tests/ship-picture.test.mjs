// How a ship is this second, for her panels (src/flight-runtime/ships/picture.js and picture-wire.js, ADR 0226), and her planned way
// (steering/track-view.js), over the steering kit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { steerKit, SHIP } from './helpers/ship-steer.mjs';
import { finalJet } from './helpers/ship-sea.mjs';
import { MIN } from './ship-route-kit.mjs';

const require = createRequire(import.meta.url);
const { createShipPicture } = require('../src/flight-runtime/ships/picture.js');
const { createShipPictureWire } = require('../src/flight-runtime/ships/picture-wire.js');
const { deckAir } = require('../src/ship/measured/deck-air.js');

const pictureOf = (k, more = {}) => createShipPicture({ ships: k.ships, store: k.store, directory: k.directory, toMagnetic: (deg) => deg - 5, windNow: () => deckAir(k.weather),
  orderedNow: k.steering.orderedNow, windowsNow: k.steering.windowsNow, clock: { now: () => k.t.now }, ...more }).pictureOf(SHIP);

test('under way: where she is, the wind over her deck, what she is steered to', async () => {
  const k = steerKit().start();
  await k.min(2);
  const p = pictureOf(k);
  assert.equal(p.id, SHIP);
  assert.equal(Math.round(p.at.magneticDeg), Math.round((k.her().headingDeg + 355) % 360));
  assert.ok(p.wind.kt > 0 && p.overDeck.kt > 0 && typeof p.overDeck.isRight === 'boolean');
  assert.deepEqual(Object.keys(p.ordered), ['courseDeg', 'kt', 'overDeck']);
  assert.ok(p.intoWind.kt >= 5);
  assert.ok(p.sunsetAt > k.t.now && p.sunsetAt < k.t.now + 24 * 60 * MIN && p.sunsetAt % MIN === 0);
  k.bridge('shipOrder', 'take', { courseDeg: 90, kt: 12 });
  assert.deepEqual([pictureOf(k).ordered.courseDeg, pictureOf(k).ordered.kt], [90, 12]);
});

test('unknown is null: no wind, no ship', async () => {
  const k = steerKit().start();
  await k.min(1);
  k.weather = null;
  await k.sec(2);
  const p = pictureOf(k);
  assert.deepEqual([p.wind, p.overDeck, p.ordered?.overDeck ?? null, p.intoWind], [null, null, null, null]);
  const lost = createShipPicture({ ships: { positionOf: () => null, motionOf: () => ({ state: 'LOST' }), observationOf: () => null, escortsOf: () => [], jetsOf: () => [] }, store: k.store, directory: k.directory,
    toMagnetic: () => null, windNow: () => null, orderedNow: () => null, windowsNow: () => ({}), clock: { now: () => 0 } }).pictureOf(SHIP);
  assert.equal(lost.sunsetAt, null);
  assert.deepEqual([lost.at, lost.motion.state, lost.weather, lost.ordered, lost.jets], [null, 'LOST', null, null, []]);
});

test('a jet on final: how far, how high, how far off the line; none without a record at her', async () => {
  const k = steerKit().start();
  await k.min(1);
  k.ok({ source: 'world', shipAircraft: { ship: SHIP, side: '405', unit: 405 } });
  k.put(405, finalJet({ ...k.her(), courseDeg: k.her().headingDeg }, 3));
  await k.sec(12, () => k.put(405, finalJet({ ...k.her(), courseDeg: k.her().headingDeg }, 3)));
  const [jet] = pictureOf(k).jets;
  assert.equal(jet.id, k.jetOf(405).id);
  assert.equal(jet.phase, 'FINAL');
  assert.ok(Math.abs(jet.behindNm - 3) < 0.15 && Math.abs(jet.acrossM) < 60 && jet.altFt > 500, JSON.stringify(jet));
  k.ok({ source: 'controller', hat: 'CV_MARSHAL', sessionHats: ['CV_MARSHAL'], end: { subjectId: jet.id, reason: 'DROPPED' } });
  assert.deepEqual(pictureOf(k).jets, []);
});

test('her planned way: turns and straights without a gap, each with its course at the end', async () => {
  const k = steerKit().start();
  k.bridge('airPlan', 'add', { kind: 'LAUNCH', startAt: k.t.now + 60 * MIN });
  await k.min(1);
  const { track, legs } = k.steering.viewOf(SHIP);
  assert.ok(track.length > 3 && track.some(t => t.turn === 'L' || t.turn === 'R'));
  track.slice(1).forEach((t, i) => assert.equal(t.fromAt, track[i].toAt));
  const onLeg = track.find(t => t.turn === null && t.fromAt <= legs[0].startAt && t.toAt > legs[0].startAt);
  assert.equal(onLeg.courseDeg, Math.round(legs[0].courseDeg) % 360);
  assert.deepEqual(Object.keys(pictureOf(k).windows), ['W1']);
  assert.equal(pictureOf(k).windows.W1.isRight, true);
  assert.equal(legs[0].brcDeg, 265, 'magnetic: 5 degrees less in this kit');
});

test('the frame: to those at her, one empty one when they leave, nothing to anybody else', () => {
  const directory = { facilityOf: (h) => (h === 'CV_X' ? 'CARRIER' : 'FIELD'), shipsOfFacility: (f) => (f === 'CARRIER' ? [SHIP] : []) };
  const session = { hats: ['CV_X'] };
  const wire = createShipPictureWire({ pictureOf: (id) => ({ id }), hatsOf: (s) => s.hats, directory, clock: { now: () => 7 } });
  assert.deepEqual(wire.frameFor(session), { version: 1, type: 'ship-picture', at: 7, ships: [{ id: SHIP }] });
  session.hats = ['TWR'];
  assert.deepEqual(wire.frameFor(session).ships, []);
  assert.equal(wire.frameFor(session), null);
  assert.equal(wire.frameFor({ hats: ['TWR'] }), null);
});
