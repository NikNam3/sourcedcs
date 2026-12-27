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
    runwayAt: () => ({ lat: 34, lon: 32 }), wallClock: { now: () => k.ms }, log: { info() {}, warn: (_text, d) => k.warned.push(d) } });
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

test('the places DCS does not give: looked at again every few minutes, one it refused stays out until another mission', () => {
  const k = kit();
  k.check.isRight('QQQQ');
  k.asked[0](true, { places: [[...RIGHT[0], false], [...RIGHT[1], true]] });
  assert.deepEqual(k.check.takenAt('QQQQ'), [1]);
  k.ms = 60_000;
  k.check.isRight('QQQQ');
  assert.equal(k.asked.length, 1);
  k.check.refuses('QQQQ', 2);
  k.ms = 130_000;
  assert.equal(k.check.isRight('QQQQ'), true, 'right meanwhile');
  k.asked[1](true, { places: RIGHT.map(p => [...p, true]) });
  assert.deepEqual(k.check.takenAt('QQQQ'), [2]);
  k.check.clear();
  assert.deepEqual(k.check.takenAt('QQQQ'), []);
});

test('static aircraft taken away are gone once DCS has done it', () => {
  const k = kit();
  assert.equal(k.check.takeAway('QQQQ', ['a']), false, 'nothing known there');
  k.check.isRight('QQQQ');
  k.asked[0](true, { places: RIGHT, statics: [[34, 32, 41, true, 'a'], [34.001, 32, 41, true, 'b']] });
  k.check.takeAway('QQQQ', ['a']);
  assert.equal(k.check.staticsAt('QQQQ').length, 2);
  k.asked[1](false, null);
  assert.equal(k.check.staticsAt('QQQQ').length, 2);
  k.check.takeAway('QQQQ', ['a']);
  k.asked[2](true, { ok: true });
  assert.deepEqual(k.check.staticsAt('QQQQ').map(s => s.name), ['b']);
});

test('what the mission has standing there comes with the answer, and goes with the mission', () => {
  const k = kit();
  assert.deepEqual(k.check.staticsAt('QQQQ'), []);
  k.check.isRight('QQQQ');
  k.asked[0](true, { places: RIGHT, statics: [[34, 32, 41, true], [34.001, 32, 1, false]] });
  assert.deepEqual(k.check.staticsAt('QQQQ').map(s => [s.spanM, s.isAircraft]), [[41, true], [1, false]]);
  k.check.clear();
  assert.deepEqual(k.check.staticsAt('QQQQ'), []);
  k.check.isRight('QQQQ');
  k.asked[1](true, { places: RIGHT, statics: {} }); // an empty Lua table
  assert.deepEqual(k.check.staticsAt('QQQQ'), []);
});
