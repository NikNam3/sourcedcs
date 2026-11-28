import assert from 'node:assert/strict';
import { test } from 'node:test';

import { none, ok } from '../src/answer.ts';

test('ok carries the value and asOf as an ISO string', () => {
  assert.deepEqual(ok(1, new Date(0)), { state: 'OK', value: 1, asOf: '1970-01-01T00:00:00.000Z' });
});

test('none carries an UPPER_SNAKE reason', () => {
  assert.deepEqual(none('DB_UNAVAILABLE'), { state: 'NONE', reason: 'DB_UNAVAILABLE' });
});

test('none refuses a reason that is not UPPER_SNAKE', () => {
  assert.throws(() => none('bad reason'), TypeError);
  assert.throws(() => none(''), TypeError);
  assert.throws(() => none('_LEADING'), TypeError);
});
