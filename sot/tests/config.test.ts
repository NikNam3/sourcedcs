import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readConfig } from '../src/config.ts';

test('appKeys holds every non-empty SOT_KEY_*, app id lower-cased with _ as -', () => {
  const config = readConfig({
    SOT_DATABASE_URL: 'x',
    SOT_KEY_CRC_SYNC: 'k1',
    SOT_KEY_SOURCEDCS_WEB: 'k2',
    SOT_KEY_EMPTY: '',
  });
  assert.deepEqual(
    [...config.appKeys],
    [
      ['crc-sync', 'k1'],
      ['sourcedcs-web', 'k2'],
    ],
  );
});

test('a missing SOT_DATABASE_URL is an error naming the variable', () => {
  assert.throws(() => readConfig({}), /SOT_DATABASE_URL/);
  assert.throws(() => readConfig({ SOT_DATABASE_URL: '' }), /SOT_DATABASE_URL/);
});

test('port defaults to 3100 and comes from PORT', () => {
  assert.equal(readConfig({ SOT_DATABASE_URL: 'x' }).port, 3100);
  assert.equal(readConfig({ SOT_DATABASE_URL: 'x', PORT: '4321' }).port, 4321);
  assert.equal(readConfig({ SOT_DATABASE_URL: 'x' }).databaseUrl, 'x');
});

test('a PORT that is not a port number is an error naming the variable', () => {
  assert.throws(() => readConfig({ SOT_DATABASE_URL: 'x', PORT: 'abc' }), /PORT/);
  assert.throws(() => readConfig({ SOT_DATABASE_URL: 'x', PORT: '70000' }), /PORT/);
});
