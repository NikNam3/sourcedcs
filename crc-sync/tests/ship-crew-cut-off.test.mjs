// An aircraft that comes to stand on somebody's way after he set out, as a player's does (src/flight/ship/deck/foot-way.js isCutOff).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isCutOff } = require('../src/flight/ship/deck/foot-way.js');

const deck = (...units) => ({ jets: {}, units }), hornet = (f, r) => ({ unit: 3, type: 'FA-18C_hornet', f, r, h: 0 });
const walks = (from, to) => ({ role: 'HANDLER', at: from, way: [from, to], since: 0 });

test('a jet on his next metres cuts him off, one beside his way or far ahead does not', () => {
  const his = walks({ f: 0, r: 0 }, { f: 100, r: 0 });
  assert.equal(isCutOff(deck(), his, 0), false);
  assert.equal(isCutOff(deck(hornet(22, 0)), his, 0), true);
  assert.equal(isCutOff(deck(hornet(22, 20)), his, 0), false);
  assert.equal(isCutOff(deck(hornet(80, 0)), his, 0), false, 'still far');
  assert.equal(isCutOff(deck(hornet(80, 0)), his, 45_000), true, 'when he comes near it');
});

test('one it came down upon walks out of it', () => {
  assert.equal(isCutOff(deck(hornet(0, 0)), walks({ f: 0, r: 5 }, { f: 0, r: 30 }), 0), false);
  assert.equal(isCutOff(deck(hornet(0, 0)), walks({ f: 0, r: 5 }, { f: 0, r: -30 }), 0), true, 'not through the middle of it');
});
