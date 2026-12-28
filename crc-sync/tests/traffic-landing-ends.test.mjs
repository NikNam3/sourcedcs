// Which runway end DCS lands nobody on, as crc-sync learns it (traffic/landing-ends.js, ADR 0218).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { createLandingEnds } = createRequire(import.meta.url)('../src/traffic/landing-ends.js');

const ends = () => createLandingEnds({ runwayEnds: () => ['QQQQ/05', 'QQQQ/23'] });

test('an end DCS never landed on: the first landing it does not make refuses it', () => {
  const e = ends();
  e.refuses('QQQQ/23');
  assert.deepEqual(e.refused(), ['QQQQ/23']);
});

test('the end DCS lands on stays open after one it broke off; the second in a row turns it round', () => {
  const e = ends();
  e.lands('QQQQ/05');
  e.refuses('QQQQ/05');
  assert.deepEqual(e.refused(), ['QQQQ/23'], 'ten landed on 05, one did not: all were sent to 23, with the wind behind them (2026-12-28)');
  e.lands('QQQQ/05');
  e.refuses('QQQQ/05');
  assert.deepEqual(e.refused(), ['QQQQ/23'], 'not in a row');
  e.refuses('QQQQ/05');
  assert.deepEqual(e.refused(), ['QQQQ/05']);
  e.refuses('QQQQ/23');
  assert.deepEqual(e.refused(), ['QQQQ/23'], 'DCS never landed there');
});

test('landed from the other side, what was known of this one is forgotten; so it is with the mission', () => {
  const e = ends();
  e.lands('QQQQ/05');
  e.lands('QQQQ/23');
  e.refuses('QQQQ/05');
  assert.deepEqual(e.refused(), ['QQQQ/05']);
  e.clear();
  assert.deepEqual(e.refused(), []);
});
