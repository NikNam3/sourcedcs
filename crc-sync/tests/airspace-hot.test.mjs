import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { msl, at, B1, B2, booking } from './helpers/airspaces.mjs';
const require = createRequire(import.meta.url);
const { runningAt, comingAt, clashOf } = require('../src/airspace/hot.js');

const ids = (list) => list.map(b => b.id);

test('a block is hot from its start up to its end', () => {
  for (const [hhmm, want] of [['1759', []], ['1800', ['b1']], ['1845', ['b1', 'b2']], ['1900', ['b1']], ['1930', []]]) {
    assert.deepEqual(ids(runningAt([B1, B2], at(hhmm))), want, hhmm);
  }
});

test('the coming ones by their start', () => {
  assert.deepEqual(ids(comingAt([B2, B1], at('1759'))), ['b1', 'b2']);
  assert.deepEqual(ids(comingAt([B2, B1], at('1800'))), ['b2']);
  assert.deepEqual(ids(comingAt([B2, B1], at('1830'))), []);
});

test('a clash needs both times and blocks; a shared edge of altitude clashes, one of time does not', () => {
  const want = (floor, ceiling, start, end) => clashOf([B1, B2], { startMs: at(start), endMs: at(end), floor: msl(floor), ceiling: msl(ceiling) })?.id ?? null;
  assert.equal(want(5000, 15000, '1930', '2000'), null);
  assert.equal(want(15000, 15500, '1845', '1850'), 'b1');
  assert.equal(want(15100, 15900, '1845', '1850'), null);
  assert.equal(want(5000, 25000, '1910', '1920'), 'b1');
  assert.equal(clashOf([B1], B1, 'b1'), null, 'never with itself');
  const later = booking('b3', 'MOAE', msl(5000), msl(9000), '1700', '1810');
  assert.equal(clashOf([B1, later], { startMs: at('1700'), endMs: at('1900'), floor: null, ceiling: null })?.id, 'b3', 'the first in time');
});
