// Handoffs between a Center, FACSFAC and the ship (docs/adr/0222) are the ordinary ones, to the owner of the airspace ahead
// (src/flight/receivers.js), through the real Lookups; nothing here is a rule for ships.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { facsfacKit } from './helpers/facsfac-kit.mjs';

const HER = { lat: 34.5, lon: 34.5 };
const [SOUTH, NORTH] = [180, 0];

async function staffed(c) {
  const k = await facsfacKit();
  c.after(k.stop);
  k.put('CVN72', HER);
  k.work('A', 'FACSFAC');
  k.work('B', 'CTR');
  k.work('C', 'CV_STRIKE');
  k.work('D', 'CV_DEP');
  return k;
}
const to = (k, from) => k.routes(from).map(r => [r.to, r.controlAt, r.released]);

test('back: the Center gives it to FACSFAC, FACSFAC to the ship', async (c) => {
  const k = await staffed(c);
  k.fly(36.5, 34.5, SOUTH);
  assert.deepEqual(to(k, 'CTR'), [['FACSFAC', 'CHECK_IN', true]]);
  k.fly(35.8, 34.5, SOUTH);
  assert.deepEqual(to(k, 'FACSFAC'), [['CV_STRIKE', 'CHECK_IN', true]], 'the 50 NM line is ahead');
});

test('out: departure gives it to FACSFAC, FACSFAC to the Center', async (c) => {
  const k = await staffed(c);
  k.fly(34.6, 34.5, NORTH);
  assert.deepEqual(to(k, 'CV_DEP'), [['FACSFAC', 'CHECK_IN', true]], 'the area of the other Positions aboard is her own');
  assert.equal(k.lookups().inAirspace('f1', 'CV_DEP'), true);
  k.fly(35.6, 34.5, NORTH);
  assert.deepEqual(to(k, 'FACSFAC'), [['CTR', 'CHECK_IN', true]]);
  assert.equal(k.lookups().inAirspace('f1', 'FACSFAC'), true);
});

test('nobody aboard: FACSFAC works her area and passes a flight over her to whoever is behind it', async (c) => {
  const k = await staffed(c);
  k.work('C');
  k.work('D');
  k.fly(35.2, 34.5, NORTH);
  assert.deepEqual(to(k, 'FACSFAC'), [['CTR', 'CHECK_IN', true]]);
  k.fly(35.2, 34.5, SOUTH);
  assert.deepEqual(to(k, 'FACSFAC'), []);
  assert.equal(k.lookups().inAirspace('f1', 'FACSFAC'), true);
});

test('one controller covering the whole ship is given it at STRIKE, and gives it to FACSFAC', async (c) => {
  const k = await staffed(c);
  k.work('C');
  k.work('D', 'CV_PRIFLY');
  k.fly(35.8, 34.5, SOUTH);
  assert.deepEqual(to(k, 'FACSFAC').map(r => r[0]), ['CV_STRIKE']);
  k.fly(34.6, 34.5, NORTH);
  assert.deepEqual(to(k, 'CV_DEP').map(r => r[0]), ['FACSFAC']);
});
