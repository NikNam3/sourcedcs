// A ship and her catapults as places of the flight world (carrier backend 1, Task 3): made from the facility files,
// written by her own Positions (`shipRole`), sent to them and to nobody else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, twoShips, cat } from './helpers/ship-kit.mjs';
import { directoryOf } from './helpers/flight-store-kit.mjs';

const require = createRequire(import.meta.url);
const { placeSpecs, initialPlaces, mergePlaces } = require('../src/flight-runtime/store/places.js');
const { newPlace } = require('../src/flight/record.js');
const { evaluateRule } = require('../src/flight/writer-rules.js');
const { sessionView } = require('../src/flight-runtime/wire/session-view.js');
const { ROLES } = require('../src/facility/roles.js');

const HER_PLACES = ['CVN72', 'CVN72/CAT1', 'CVN72/CAT2', 'CVN72/CAT3', 'CVN72/CAT4'];

test('one place for the ship, one for each catapult', () => {
  assert.deepEqual(placeSpecs(directoryOf(['carrier'])).map(s => [s.id, s.placeKind]),
    HER_PLACES.map(id => [id, id.includes('/') ? 'catapult' : 'ship']));
  assert.deepEqual(initialPlaces(directoryOf(['carrier']))[cat(3)].values, { ship: 'CVN72' });
});

test('shipRole: her Position with the role, and nobody else', () => {
  const k = shipKit({ files: twoShips() });
  const ask = (hat, subject) => evaluateRule({ by: 'shipRole', role: ROLES.CV_PRIFLY },
    { hat, subject, input: {}, args: {}, world: k.world(), lookups: k.lookups });
  assert.equal(ask('CV_PRIFLY', k.world().places[cat(1)]), null);
  assert.equal(ask('CV_PRIFLY', k.world().places.CVN72), null);
  assert.deepEqual(ask('CV_BRIDGE', k.world().places[cat(1)]), { refusal: 'NOT_WRITER', by: 'CV_PRIFLY' });
  assert.deepEqual(ask('CV_PRIFLY_71', k.world().places[cat(1)]), { refusal: 'NOT_WRITER', by: 'CV_PRIFLY' });
  const end = newPlace({ id: 'LTAG/05', placeKind: 'runwayEnd', facts: ['releaseSwitch'] });
  assert.equal(ask('CV_PRIFLY', end).refusal, 'NOT_WRITER');
});

test('her Positions are sent her places, an airfield\'s are not', () => {
  const directory = directoryOf(['incirlik', 'carrier']);
  const k = shipKit();
  const world = { ...k.world(), places: initialPlaces(directory) };
  const placesFor = (hat) => [...sessionView({ world, hats: [hat], marks: {}, lookups: k.lookups, now: 0, directory, planLink: {} }).places.keys()];
  assert.deepEqual(placesFor('CV_DEP').sort(), HER_PLACES);
  assert.ok(placesFor('LC').length > 0);
  assert.ok(!placesFor('LC').some(id => id.startsWith('CVN72')));
});

test('a stored ship no file names stops start-up', () => {
  const stored = { CVN71: newPlace({ id: 'CVN71', placeKind: 'ship', facts: [] }) };
  assert.match(mergePlaces(stored, directoryOf(['carrier'])).error, /CVN71 is not in any facility file/);
});
