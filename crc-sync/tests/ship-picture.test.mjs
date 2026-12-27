// How a ship is this second, for her panels (src/flight-runtime/ships/picture.js and picture-wire.js, ADR 0226), and her planned way
// (steering/track-view.js), over the steering kit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { steerKit, SHIP } from './helpers/ship-steer.mjs';
import { STEERING } from './helpers/ship-kit.mjs';
import { finalJet } from './helpers/ship-sea.mjs';
import { MIN } from './ship-route-kit.mjs';

const require = createRequire(import.meta.url);
const { createShipPicture } = require('../src/flight-runtime/ships/picture.js');
const { createCameBack } = require('../src/flight-runtime/ships/came-back.js');
const { createShipPictureWire } = require('../src/flight-runtime/ships/picture-wire.js');
const { deckAir } = require('../src/ship/measured/deck-air.js');

const pictureOf = (k, more = {}) => createShipPicture({ ships: k.ships, store: k.store, directory: k.directory, toMagnetic: (deg) => deg - 5, windNow: () => deckAir(k.weather),
  orderedNow: k.steering.orderedNow, windowsNow: k.steering.windowsNow, layoutNow: k.steering.layoutNow, cameBackTo: createCameBack({ store: k.store, clock: { now: () => k.t.now } }).of, fieldAt: () => null, lookupsFor: k.lookupsFor, clock: { now: () => k.t.now }, ...more }).pictureOf(SHIP);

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
    toMagnetic: () => null, windNow: () => null, orderedNow: () => null, windowsNow: () => ({}), layoutNow: () => ({ axisDeg: null, stations: {} }), cameBackTo: () => [], fieldAt: () => null, lookupsFor: k.lookupsFor, clock: { now: () => 0 } }).pictureOf(SHIP);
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

test('the formation as seen from her: stations go round with its axis, the plane guard\'s with her; who is in the way of jets', async () => {
  const k = steerKit().start();
  k.bridge('airPlan', 'add', { kind: 'LAUNCH', startAt: k.t.now + 60 * MIN });
  for (const name of Object.values(STEERING.escorts)) k.dcs.add(name, { ...k.her(), lat: k.her().lat + 0.05 });
  await k.min(2);
  k.bridge('shipOrder', 'stations', { stations: { DDG1: [3, 6], CG1: [90, 5] } });
  k.bridge('shipOrder', 'guard', { escort: 'DDG2' });
  await k.sec(2);
  const { formation, escorts } = pictureOf(k), of = (id) => escorts.find(e => e.id === id);
  assert.ok(formation.axisDeg >= 0 && formation.fairwayNm > formation.fairwayHalfNm);
  assert.ok(Math.abs((of('CG1').station.bearingDeg - formation.axisDeg + 720) % 360 - 90) < 1.1);
  assert.deepEqual(['CG1', 'DDG1', 'DDG2'].map(id => of(id).station.isInWay), [false, true, false]);
  assert.ok(Math.abs((of('DDG2').station.bearingDeg - k.her().headingDeg + 720) % 360 - 165) < 2);
  assert.ok(Math.abs(of('CG1').at.nm - 3) < 1 && Math.abs((of('CG1').at.bearingDeg + 180) % 360 - 180) < 15, JSON.stringify(of('CG1')));
});

test('who came back stays on the board while the event lasts; one dropped does not', async () => {
  const k = steerKit().start();
  await k.min(1);
  const cameBack = createCameBack({ store: k.store, clock: { now: () => k.t.now } });
  const [aboard, dropped, away] = ['405', '406', '407'].map(side => k.ok({ source: 'world', shipAircraft: { ship: SHIP, side, type: 'FA-18C_hornet' } }).cause.subjectId);
  k.ok({ source: 'world', subjectId: away, fact: 'recovery', kind: 'seen', args: {} });
  k.ok({ source: 'world', end: { subjectId: aboard, reason: 'ABOARD' } });
  k.ok({ source: 'controller', hat: 'CV_PRIFLY', sessionHats: ['CV_PRIFLY'], end: { subjectId: dropped, reason: 'DROPPED' } });
  k.ok({ source: 'controller', hat: 'CV_PRIFLY', sessionHats: ['CV_PRIFLY'], end: { subjectId: away, reason: 'DIVERTED' } });
  assert.deepEqual(cameBack.of(SHIP).map(l => [l.side, l.type, l.reason]), [['405', 'FA-18C_hornet', 'ABOARD'], ['407', 'FA-18C_hornet', 'DIVERTED']]);
  k.t.now += 91 * MIN;
  assert.deepEqual(cameBack.of(SHIP), []);
});

test('the frame: to those at her, one empty one when they leave, nothing to anybody else', () => {
  const directory = { facilityOf: (h) => (h === 'CV_X' ? 'CARRIER' : 'FIELD'), shipsOfFacility: (f) => (f === 'CARRIER' ? [SHIP] : []), shipIds: () => [SHIP], shipAreaOf: () => ({ within: ['SEA'] }) };
  const session = { hats: ['CV_X'] };
  const wire = createShipPictureWire({ pictureOf: (id) => ({ id, marshalDme: { sa1: 21 }, jets: [{ id: 'sa1' }], deck: { units: [] } }), hatsOf: (s) => s.hats, directory, ownersOf: (id) => (id === 'SEA' ? ['CENTER'] : []), clock: { now: () => 7 } });
  assert.deepEqual(wire.frameFor(session), { version: 1, type: 'ship-picture', at: 7, ships: [{ id: SHIP, marshalDme: { sa1: 21 }, jets: [{ id: 'sa1' }], deck: { units: [] } }] });
  const [outside] = wire.frameFor({ hats: ['CENTER'] }).ships;
  assert.deepEqual([outside.id, outside.marshalDme, outside.jets, outside.deck], [SHIP, { sa1: 21 }, [], null], 'whose airspace she is in: no jets of hers, no deck');
  assert.equal(wire.frameFor({ hats: ['CENTER', 'CV_X'] }).ships.length, 1, 'aboard as well: once');
  session.hats = ['TWR'];
  assert.deepEqual(wire.frameFor(session).ships, []);
  assert.equal(wire.frameFor(session), null);
  assert.equal(wire.frameFor({ hats: ['TWR'] }), null);
});
