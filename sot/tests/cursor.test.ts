import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatCursor, parseCursor } from '../src/stream/cursor.ts';

test('a cursor formats with its topics sorted and parses back', () => {
  const id = formatCursor({
    epoch: 'e',
    seqs: new Map([
      ['b', 2],
      ['a', 1],
    ]),
  });
  assert.equal(id, 'e~a=1,b=2');
  const parsed = parseCursor(id);
  assert.ok(parsed !== null);
  assert.equal(parsed.epoch, 'e');
  assert.deepEqual(
    [...parsed.seqs],
    [
      ['a', 1],
      ['b', 2],
    ],
  );
});

test('a cursor with no topics round-trips', () => {
  assert.equal(formatCursor({ epoch: 'e', seqs: new Map() }), 'e~');
  assert.deepEqual(parseCursor('e~'), { epoch: 'e', seqs: new Map() });
});

test('topic names with dots and dashes parse', () => {
  assert.deepEqual(
    [...(parseCursor('e~flight-plans.dd1801=12,sim.time=0')?.seqs ?? [])],
    [
      ['flight-plans.dd1801', 12],
      ['sim.time', 0],
    ],
  );
});

test('absent or malformed cursors are null', () => {
  for (const id of [
    undefined,
    '',
    'garbage',
    'e~a=-1',
    'e~a=x',
    'e~a=1.5',
    'e~a=',
    'e~=1',
    'e~a=1,',
    'e~a=1,a=2',
    '~a=1',
    'e~a=1~b=2',
    `e~a=${'9'.repeat(20)}`,
  ]) {
    assert.equal(parseCursor(id), null, String(id));
  }
});
