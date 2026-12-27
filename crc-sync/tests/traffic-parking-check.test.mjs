// A field's parking places are DCS's own, by number and place, or nobody is moved there (docs/adr/0221).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createParkingCheck } = require('../src/traffic/parking-check.js');

const SPOTS = [{ id: 1, name: '10', lat: 34, lon: 32 }, { id: 2, name: '11', lat: 34.001, lon: 32 }];
const RIGHT = SPOTS.map(s => [s.id, s.lat, s.lon]);

function kit() {
  const k = { ms: 0, asked: [], warned: [] };
  k.check = createParkingCheck({ networks: { of: () => ({ spots: SPOTS }) }, dcs: { askField: (_f, _w, _lua, done) => { k.asked.push(done); return true; } },
    runwayAt: () => ({ lat: 34, lon: 32 }), wallClock: { now: () => k.ms }, log: { warn: (_text, d) => k.warned.push(d) } });
  return k;
}

test('not before DCS has said so; asked once, again when it did not answer', () => {
  const k = kit();
  assert.equal(k.check.isRight('QQQQ'), false);
  assert.equal(k.check.isRight('QQQQ'), false);
  assert.equal(k.asked.length, 1);
  k.asked[0](false, null);
  k.ms = 11_000;
  k.check.isRight('QQQQ');
  k.asked[1](true, { places: [...RIGHT, [9, 35, 32]] });
  assert.equal(k.check.isRight('QQQQ'), true);
  assert.equal(k.asked.length, 2);
});

test('a place with another number, moved or gone: not right, and which ones', () => {
  for (const places of [[[2, 34, 32], [1, 34.001, 32]], [[1, 34.0001, 32], RIGHT[1]], [RIGHT[1]]]) {
    const k = kit();
    k.check.isRight('QQQQ');
    k.asked[0](true, { places });
    assert.equal(k.check.isRight('QQQQ'), false);
    assert.match(k.warned[0].places, /10/);
  }
});

test('another mission: asked anew, and an answer of the last one does not count', () => {
  const k = kit();
  k.check.isRight('QQQQ');
  k.check.clear();
  k.check.isRight('QQQQ');
  k.asked[0](true, { places: RIGHT });
  assert.equal(k.check.isRight('QQQQ'), false);
  k.asked[1](true, { places: RIGHT });
  assert.equal(k.check.isRight('QQQQ'), true);
});
