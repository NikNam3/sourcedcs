// The ship's numbers (state page machine N; CV NATOPS 6.4.1, 5.13): marshal radial, departure radial, divert fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, twoShips, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { marshalDegOf } = require('../src/flight/ship/numbers.js');
const { shipPlaces } = require('../src/flight-runtime/wire/ship-view.js');

const [MARSHAL, DEP] = ['CV_MARSHAL', 'CV_DEP'];
const ok = (out) => { assert.ok(out.item, JSON.stringify(out)); return out; };
function setUp(files) {
  const k = shipKit(files ? { files } : {});
  k.final = { CVN72: 20, CVN71: 350 };
  k.lookups.finalBearing = (ship) => k.final[ship];
  k.marshal = (ship = SHIP) => marshalDegOf(k.world(), ship, k.lookups);
  return k;
}

test('the marshal radial is opposite the final bearing and moves with it; by hand it stays; two ships', () => {
  const k = setUp(twoShips());
  assert.deepEqual([k.marshal(), k.marshal('CVN71')], [200, 170]);
  k.final.CVN72 = 180;
  assert.equal(k.marshal(), 360, 'north is 360');
  ok(k.type(MARSHAL, SHIP, 'MRAD 170'));
  k.final.CVN72 = 90;
  assert.deepEqual([k.marshal(), k.fact(SHIP, 'shipNumbers').state, k.marshal('CVN71')], [170, 'BY_HAND', 170]);
  ok(k.type(MARSHAL, SHIP, 'X MRAD'));
  assert.equal(k.marshal(), 270);
  k.final.CVN72 = null;
  assert.equal(k.marshal(), null, 'she is not on the wind');
});

test('departure radial and divert fields, by those who say them', () => {
  const k = setUp();
  ok(k.type(DEP, SHIP, 'DRAD 020'));
  ok(k.type(MARSHAL, SHIP, 'DIV LTAG'));
  ok(k.type(MARSHAL, SHIP, 'DIV LCRA'));
  const v = () => k.fact(SHIP, 'shipNumbers').values;
  assert.deepEqual(v(), { marshalDeg: null, departureDeg: 20, divertFields: ['LTAG', 'LCRA'] });
  ok(k.type(MARSHAL, SHIP, 'X DIV LTAG'));
  ok(k.type(DEP, SHIP, 'X DRAD'));
  assert.deepEqual(v(), { marshalDeg: null, departureDeg: null, divertFields: ['LCRA'] });
});

test('refused: no such radial, no such field, twice, the wrong Position', () => {
  const k = setUp();
  for (const text of ['MRAD 361', 'MRAD 0', 'MRAD', 'DIV XXXX', 'DIV', 'DIV LTAG LCRA']) assert.equal(k.type(MARSHAL, SHIP, text).refusal, 'BAD_ARGS', text);
  ok(k.type(MARSHAL, SHIP, 'DIV LTAG'));
  assert.equal(k.type(MARSHAL, SHIP, 'DIV LTAG').refusal, 'BAD_TRANSITION');
  assert.equal(k.type(MARSHAL, SHIP, 'X DIV LCRA').refusal, 'BAD_TRANSITION');
  assert.equal(k.type(MARSHAL, SHIP, 'X MRAD').refusal, 'BAD_TRANSITION');
  assert.equal(k.type(DEP, SHIP, 'MRAD 170').refusal, 'NOT_WRITER');
  assert.equal(k.type(MARSHAL, SHIP, 'DRAD 170').refusal, 'NOT_WRITER');
});

test('her controllers are sent the numbers as they are now', () => {
  const k = setUp();
  const ship = () => shipPlaces(k.world(), [DEP], k.directory, k.lookups).find(p => p.id === SHIP);
  assert.deepEqual(ship().numbers, { finalDeg: 20, brcDeg: 29, marshalDeg: 200 });
  k.final.CVN72 = 25;
  assert.deepEqual(ship().numbers, { finalDeg: 25, brcDeg: 34, marshalDeg: 205 });
});
