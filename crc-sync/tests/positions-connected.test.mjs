// Which Positions one controller may hold together, and what a given one cuts off (Ankara's sectors, design §6, §7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { isConnected, cutOff } = createRequire(import.meta.url)('../src/positions/connected.js');
const row = { A: ['B'], B: ['A', 'C'], C: ['B', 'D'], D: ['C'] };

test('a set is connected when every Position is reached over neighbours of the set', () => {
  assert.equal(isConnected(row, ['A', 'B']), true);
  assert.equal(isConnected(row, ['A', 'C']), false);
  assert.equal(isConnected(row, ['D', 'B', 'C']), true, 'the order does not matter');
  assert.equal(isConnected(row, ['A']), true);
  assert.equal(isConnected(row, []), true);
  assert.equal(isConnected(null, ['A', 'C']), true, 'a Facility without the key has no rule');
});

test('a Position the map does not name stands alone, and never breaks the others', () => {
  assert.equal(isConnected(row, ['A', 'B', 'OPS']), true);
});

test('what is cut off goes along: every part but the largest', () => {
  assert.deepEqual(cutOff(row, ['A', 'B', 'C', 'D'], ['B']), ['A']);
  assert.deepEqual(cutOff(row, ['A', 'B', 'C'], ['B']), ['C'], 'equal parts: the one held first stays');
  assert.deepEqual(cutOff(row, ['C', 'A', 'B'], ['B']), ['A']);
  assert.deepEqual(cutOff(row, ['A', 'B'], ['B']), []);
  assert.deepEqual(cutOff(row, ['A', 'B', 'C', 'D'], ['A', 'D']), []);
  assert.deepEqual(cutOff(null, ['A', 'B', 'C'], ['B']), []);
});
