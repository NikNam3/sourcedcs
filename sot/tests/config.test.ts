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

test('a bare SOT_KEY_ (no app id) is an error naming the variable', () => {
  assert.throws(() => readConfig({ SOT_DATABASE_URL: 'x', SOT_KEY_: 'k1' }), /SOT_KEY_ /);
});

test('two variables for the same app id are an error naming both', () => {
  assert.throws(
    () => readConfig({ SOT_DATABASE_URL: 'x', SOT_KEY_CRC_SYNC: 'k1', SOT_KEY_crc_sync: 'k2' }),
    (error: Error) =>
      error.message.includes('SOT_KEY_CRC_SYNC') &&
      error.message.includes('SOT_KEY_crc_sync') &&
      error.message.includes('crc-sync'),
  );
});

test('two apps with the same key are an error naming both variables, never the key', () => {
  assert.throws(
    () => readConfig({ SOT_DATABASE_URL: 'x', SOT_KEY_CRC_SYNC: 'secret-key', SOT_KEY_ATOBRIEF: 'secret-key' }),
    (error: Error) =>
      error.message.includes('SOT_KEY_CRC_SYNC') &&
      error.message.includes('SOT_KEY_ATOBRIEF') &&
      !error.message.includes('secret-key'),
  );
});

test('a variable that gives an app id that is not a name is an error naming the variable, never the key', () => {
  for (const name of [
    'SOT_KEY__X',
    'SOT_KEY_X_',
    'SOT_KEY_A__B',
    'SOT_KEY_A.B',
    'SOT_KEY_A~B',
    'SOT_KEY_A=B',
    'SOT_KEY_A,B',
  ]) {
    assert.throws(
      () => readConfig({ SOT_DATABASE_URL: 'x', [name]: 'secret-key' }),
      (error: Error) => error.message.includes(name) && !error.message.includes('secret-key'),
      name,
    );
  }
  assert.deepEqual([...readConfig({ SOT_DATABASE_URL: 'x', SOT_KEY_APP2_X: 'k' }).appKeys], [['app2-x', 'k']]);
});
