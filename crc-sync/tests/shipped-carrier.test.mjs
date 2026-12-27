// The carrier's facility file as it ships and FACSFAC's (config/efsp-facility-{carrier,facsfac}.json): two Facilities, neither covers the other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { facsfacKit, RECORDS } from './helpers/facsfac-kit.mjs';

const dir = path.join(import.meta.dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(dir, p), 'utf8'));
const shipped = () => read('config/efsp-facility-carrier.json');
const facsfac = () => read('config/efsp-facility-facsfac.json');
const others = () => ['fixtures/facility-s2/efsp-facility-center.json', 'fixtures/facility-facsfac/efsp-facility-nicosia.json'].map(f => read(`tests/${f}`));
const SHIP = 'CVN72', HERE = { lat: 35, lon: 35 };
const kit = () => facsfacKit({ files: [...others(), facsfac(), shipped()], records: RECORDS });

test('an empty Position goes to the nearest one above that is worked, never to one below; FACSFAC covers nobody aboard and nobody covers him', async () => {
  const k = await kit();
  const { consolidationOf, positionsOf } = k.directory;
  const order = positionsOf('CARRIER');
  assert.deepEqual(order, ['CV_STRIKE', 'CV_MARSHAL', 'CV_APP_A', 'CV_APP_B', 'CV_DEP', 'CV_PRIFLY', 'CV_BRIDGE', 'CV_HANDLER']);
  for (const [i, p] of order.entries()) assert.deepEqual(consolidationOf(p), order.slice(0, i).reverse(), p);
  assert.deepEqual(positionsOf('FACSFAC'), ['FACSFAC']);
  assert.deepEqual(consolidationOf('FACSFAC'), []);
  k.stop();
});

test('FACSFAC alone keeps a flight over the ship: nobody aboard has it', async () => {
  const k = await kit();
  k.put(SHIP, HERE);
  k.work('one', 'FACSFAC');
  k.fly(35, 35.1, 270);
  assert.deepEqual(k.routes('FACSFAC').map(r => r.to), []);
  k.fly(35, 33.4, 270, 25000);
  assert.deepEqual(k.routes('FACSFAC').map(r => r.to), ['LCCCWL']);
  k.stop();
});

test('FACSFAC closed: nobody aboard covers him; a flight going out leaves with due regard (DUE)', async () => {
  const k = await kit();
  k.put(SHIP, HERE);
  k.work('ship', ...k.directory.positionsOf('CARRIER'));
  k.fly(35, 34.6, 270);
  assert.equal(k.lookups().staffed('FACSFAC'), false);
  assert.deepEqual(k.routes('CV_DEP').map(r => r.to), ['FACSFAC'], 'named as any Center that is closed');
  k.stop();
});

test('two controllers: FACSFAC gives a flight coming in to STRIKE, MARSHAL (who covers him) gives one going out to FACSFAC', async () => {
  const k = await kit();
  k.put(SHIP, HERE);
  k.work('center', 'FACSFAC');
  k.work('ship', 'CV_MARSHAL', 'CV_APP_A', 'CV_APP_B', 'CV_DEP', 'CV_PRIFLY', 'CV_BRIDGE', 'CV_HANDLER', 'CV_STRIKE');
  k.fly(35, 33.6, 90);
  assert.deepEqual(k.routes('FACSFAC').map(r => r.to), ['CV_STRIKE']);
  k.fly(35, 34.6, 270);
  assert.deepEqual(k.routes('CV_MARSHAL').map(r => r.to), ['FACSFAC']);
  assert.deepEqual(k.routes('CV_DEP').map(r => r.to), ['FACSFAC']);
  k.stop();
});

test('their frequencies are records of the SOT, by the names it has', () => {
  for (const { positionServices, frequencyOwners } of [shipped(), facsfac()]) assert.deepEqual(Object.values(positionServices).flat().filter(k => !frequencyOwners.includes(k.split('/')[0])), []);
  assert.deepEqual(shipped().positionServices.CV_APP_B, ['CVN-72/APP2']);
});
