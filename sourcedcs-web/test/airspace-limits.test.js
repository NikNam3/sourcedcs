'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLimit, formatLimit, formatBlock } = require('../public/js/airspace-limits.js');

const LIMITS = [
  ['5000', { value: 5000, unit: 'MSL' }],
  ['0', { value: 0, unit: 'MSL' }],
  ['500 AGL', { value: 500, unit: 'AGL' }],
  ['FL280', { value: 280, unit: 'FL' }],
];

test('a limit is read as it is written', () => {
  for (const [text, limit] of LIMITS) {
    assert.deepEqual(parseLimit(text), limit);
    assert.equal(formatLimit(limit, 'SFC'), text);
  }
});

test('the other ways to write one', () => {
  assert.deepEqual(parseLimit(' fl 280 '), { value: 280, unit: 'FL' });
  assert.deepEqual(parseLimit('5,000 ft'), { value: 5000, unit: 'MSL' });
  assert.deepEqual(parseLimit('5000 MSL'), { value: 5000, unit: 'MSL' });
  assert.deepEqual(parseLimit('500agl'), { value: 500, unit: 'AGL' });
  assert.equal(parseLimit(''), null);
  assert.equal(parseLimit('  '), null);
});

test('an unreadable one is undefined, never a guess', () => {
  for (const text of ['abc', '5000.5', '-100', 'FL', '5000 QNH', '50 00', 'FL280 AGL', '5,00']) {
    assert.equal(parseLimit(text), undefined, text);
  }
});

test('a block names its open ends', () => {
  assert.equal(formatBlock(LIMITS[0][1], { value: 150, unit: 'FL' }), '5000–FL150');
  assert.equal(formatBlock(null, null), 'SFC–UNL');
});
