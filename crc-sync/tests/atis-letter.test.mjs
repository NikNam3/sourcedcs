// The ATIS letter (V26-PLAN-4A step 6, ADR 0189; 7110.65 2-9-1 b, 2-9-2 b): A to Z in order, on regardless of a new day,
// a new letter on every change of what the broadcast says (a new observation, a runway or approach change), back to A
// after an interruption of more than 12 hours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { letterFor, observationSlot } = require('../src/atis/letter.js');

const H = 3600_000;

test('the first broadcast is A; the same content keeps its letter', () => {
  assert.equal(letterFor({ prev: null, key: 'k1', nowWall: 0 }), 'A');
  assert.equal(letterFor({ prev: { letter: 'C', key: 'k1', offAirAt: null }, key: 'k1', nowWall: 0 }), 'C');
});

test('new content is the next letter, Z wraps to A', () => {
  assert.equal(letterFor({ prev: { letter: 'C', key: 'k1', offAirAt: null }, key: 'k2', nowWall: 0 }), 'D');
  assert.equal(letterFor({ prev: { letter: 'Z', key: 'k1', offAirAt: null }, key: 'k2', nowWall: 0 }), 'A');
});

test('back on the air: within 12 h the sequence goes on; after more than 12 h it starts at A', () => {
  const prev = { letter: 'K', key: 'k1', offAirAt: 10 * H };
  assert.equal(letterFor({ prev, key: 'k1', nowWall: 22 * H }), 'K');
  assert.equal(letterFor({ prev, key: 'k2', nowWall: 22 * H }), 'L');
  assert.equal(letterFor({ prev, key: 'k1', nowWall: 22 * H + 1 }), 'A');
});

test('the observation slot: the routine observation the time falls in, by the field interval', () => {
  const at = Date.UTC(2016, 5, 21, 10, 47);
  assert.equal(observationSlot(at, 60), Date.UTC(2016, 5, 21, 10, 0));
  assert.equal(observationSlot(at, 30), Date.UTC(2016, 5, 21, 10, 30));
});
