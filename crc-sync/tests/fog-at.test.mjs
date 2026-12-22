// The mission's fog at one moment (src/sim/fog-at.js, ADR 0188): the editor's keys, slid between in a straight line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fogAt } = require('../src/sim/fog-at.js');

const FOG = { keys: [
  { atZuluMs: 1000, visibilityM: 12000, thicknessM: 310 },
  { atZuluMs: 2000, visibilityM: 27000, thicknessM: 260 },
  { atZuluMs: 3000, visibilityM: 100000, thicknessM: 0 },
] };

test('no fog, or no keys, is no fog', () => {
  assert.equal(fogAt(null, 0), null);
  assert.equal(fogAt({ keys: [] }, 0), null);
});

test('before the first key the first holds, at a key that key', () => {
  assert.deepEqual(fogAt(FOG, 0), { visibilityM: 12000, thicknessM: 310 });
  assert.deepEqual(fogAt(FOG, 2000), { visibilityM: 27000, thicknessM: 260 });
});

test('between two keys both values slide in a straight line', () => {
  assert.deepEqual(fogAt(FOG, 1500), { visibilityM: 19500, thicknessM: 285 });
  assert.deepEqual(fogAt(FOG, 2500), { visibilityM: 63500, thicknessM: 130 });
});

test('a fog of no thickness is no fog, so after a last key of 0 there is none', () => {
  assert.equal(fogAt(FOG, 3000), null);
  assert.equal(fogAt(FOG, 9e9), null);
});

test('the older static fog is one key, the same at every moment', () => {
  const one = { keys: [{ atZuluMs: 5000, visibilityM: 800, thicknessM: 150 }] };
  assert.deepEqual(fogAt(one, 0), { visibilityM: 800, thicknessM: 150 });
  assert.deepEqual(fogAt(one, 9e9), { visibilityM: 800, thicknessM: 150 });
});
