// A ship's own area (src/airspace/ship-areas.js; docs/adr/0222): 50 NM round her inside the areas her file names, while one of its owners
// is there; else the area under it. A world without ships answers as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { facsfacKit, files, carrierWithArea, RECORDS } from './helpers/facsfac-kit.mjs';
import { twoShips } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { validateFacility } = require('../src/facility/schema.js');
const { checkAcross } = require('../src/facility/checks.js');
const { createFieldOwner } = require('../src/flight-runtime/plans/field-owner.js');

const HER = { lat: 34.5, lon: 34.5 };
const NM = 1 / 60;
const ALL = ['CV_DEP', 'CV_STRIKE', 'CV_MARSHAL', 'CV_APP_A', 'CV_APP_B'];

test('the fixture files are valid, alone and together', () => {
  const all = files(carrierWithArea());
  for (const c of all) assert.equal(validateFacility(c), null, c.facility);
  assert.equal(checkAcross(all.map(config => ({ file: config.facility, config }))), null);
});

test('inside 50 NM it is hers, outside FACSFAC\'s; it moves with her', async (c) => {
  const k = await facsfacKit();
  c.after(k.stop);
  k.work('A', 'CV_PRIFLY');
  k.put('CVN72', HER);
  assert.deepEqual(k.who(34.5, 34.5), ALL, 'PRIFLY covers every empty Position of hers');
  assert.deepEqual(k.who(34.5 + 49.5 * NM, 34.5), ALL);
  assert.deepEqual(k.who(34.5 + 50.5 * NM, 34.5), ['FACSFAC']);
  assert.deepEqual(k.who(34.5, 34.5, 0), ALL, 'surface up');
  k.put('CVN72', { lat: 33.6, lon: 34.5 });
  assert.deepEqual(k.who(34.5 + 49.5 * NM, 34.5), ['FACSFAC']);
  assert.deepEqual(k.who(33.6, 34.5), ALL);
});

test('she never takes air her file does not name: another Center\'s, above FL305, nobody\'s', async (c) => {
  const k = await facsfacKit();
  c.after(k.stop);
  k.work('A', 'CV_PRIFLY');
  k.put('CVN72', { lat: 35.9, lon: 33.1 });
  assert.deepEqual(k.who(35.95, 33.2), ALL);
  assert.deepEqual(k.who(36.1, 33.2), ['CTR'], 'sailing north takes nothing from the Center');
  assert.deepEqual(k.who(35.9, 33.1, 31000), ['LCCCE']);
  assert.deepEqual(k.who(35.9, 33.1, 25000), ALL, 'every one of `within`');
  assert.equal(k.who(35.9, 32.9), null, 'nobody\'s stays nobody\'s');
});

test('without an owner there, or while nobody knows where she is, the area under hers answers', async (c) => {
  const k = await facsfacKit();
  c.after(k.stop);
  k.put('CVN72', HER);
  assert.deepEqual(k.who(34.5, 34.5), ['FACSFAC'], 'nobody aboard');
  k.work('A', 'CV_HANDLER', 'CV_BRIDGE');
  assert.deepEqual(k.who(34.5, 34.5), ['FACSFAC'], 'the handler and the bridge control no aircraft');
  k.work('A', 'CV_DEP');
  assert.deepEqual(k.who(34.5, 34.5), ['CV_DEP'], 'only who is there');
  k.put('CVN72', null);
  assert.deepEqual(k.who(34.5, 34.5), ['FACSFAC']);
  k.put('CVN72', { lat: null, lon: 34.5 });
  assert.deepEqual(k.who(34.5, 34.5), ['FACSFAC']);
});

test('the answer: her name, no record\'s id, the class under it, and whose that is', async (c) => {
  const k = await facsfacKit();
  c.after(k.stop);
  k.work('A', 'CV_STRIKE');
  k.put('CVN72', HER);
  const under = { airspaceId: 'FACSFAC-E', name: 'FACSFAC-E', positionIds: ['FACSFAC'], airspaceClass: 'E' };
  assert.deepEqual(k.areas.jurisdictionAt({ ...HER, altFt: 5000 }), { airspaceId: null, name: 'CVN72', positionIds: ['CV_STRIKE'], airspaceClass: 'E', under });
  assert.equal(k.areas.all().length, RECORDS.length, 'she is no record');
  assert.equal(k.areas.isInside('FACSFAC-E', { ...HER, altFt: 5000 }), true, 'the area under hers is where it was');
});

test('two ships: the nearer one has the point, and an empty one leaves it to the other', async (c) => {
  const [one, two] = twoShips();
  const k = await facsfacKit({ files: files(carrierWithArea(one), carrierWithArea(two, 'CVN71', 'CV_STRIKE_71')) });
  c.after(k.stop);
  k.put('CVN72', { lat: 34.5, lon: 34 });
  k.put('CVN71', { lat: 34.5, lon: 34.6 });
  k.work('A', 'CV_STRIKE');
  k.work('B', 'CV_STRIKE_71');
  assert.deepEqual([k.who(34.5, 34.1), k.who(34.5, 34.5)], [['CV_STRIKE'], ['CV_STRIKE_71']]);
  k.work('B');
  assert.deepEqual(k.who(34.5, 34.5), ['CV_STRIKE']);
});

test('a world without ships answers with the keys it had', async (c) => {
  const k = await facsfacKit({ files: files() });
  c.after(k.stop);
  assert.deepEqual(k.areas.jurisdictionAt({ ...HER, altFt: 5000 }), { airspaceId: 'FACSFAC-E', name: 'FACSFAC-E', positionIds: ['FACSFAC'], airspaceClass: 'E' });
  assert.equal(k.areas.jurisdictionAt({ lat: 34.5, lon: 32, altFt: 5000 }), null);
  assert.deepEqual(k.warnings, []);
});

test('an area her file names and the SOT does not have is logged', async (c) => {
  const k = await facsfacKit({ records: RECORDS.filter(r => r.airspaceId !== 'FACSFAC-C') });
  c.after(k.stop);
  assert.deepEqual(k.warnings, [['a ship is limited to airspaces there are none of', { ship: 'CVN72', missing: ['FACSFAC-C'] }]]);
});

test('a field she passes stays the fixed area\'s: its plans are not hers', async (c) => {
  const k = await facsfacKit();
  c.after(k.stop);
  k.work('A', 'CV_PRIFLY');
  k.put('CVN72', HER);
  const owner = createFieldOwner({ fieldAt: () => ({ ...HER, elevM: 10 }), jurisdictionAt: k.areas.jurisdictionAt, ready: () => true, isPosition: k.directory.isPosition });
  assert.deepEqual(owner.ownerOf('LCEN'), { positionId: 'FACSFAC' });
});
