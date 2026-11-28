import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DatabaseError, databaseErrors, isUnavailable, sqlstateOf } from '../src/db/database-error.ts';
import type { Db } from '../src/db/db.ts';

const withCode = (code: string, message = 'fake'): Error => Object.assign(new Error(message), { code });

test('connection failures are unavailable', () => {
  for (const code of ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT'])
    assert.equal(isUnavailable(withCode(code)), true, code);
});

test('a pool connection timeout and a lost connection are unavailable', () => {
  assert.equal(isUnavailable(new Error('timeout exceeded when trying to connect')), true);
  assert.equal(isUnavailable(new Error('Connection terminated unexpectedly')), true);
  const timeout = new Error('Connection terminated due to connection timeout', { cause: new Error('x') });
  assert.equal(isUnavailable(timeout), true);
});

test('a connect to several addresses that all refuse is unavailable', () => {
  assert.equal(isUnavailable(new AggregateError([withCode('ECONNREFUSED'), withCode('ECONNREFUSED')])), true);
});

test('SQLSTATE class 08 (connection exception) is unavailable', () => {
  for (const code of ['08000', '08003', '08006', '08001', '08004'])
    assert.equal(isUnavailable(withCode(code)), true, code);
});

test('57P01, 57P02 and 57P03 (shutdown, cannot connect now) are unavailable', () => {
  for (const code of ['57P01', '57P02', '57P03']) assert.equal(isUnavailable(withCode(code)), true, code);
});

test('a closed PGlite is unavailable', () => {
  assert.equal(isUnavailable(new Error('PGlite is closed')), true);
});

test('constraint, data and syntax errors are not unavailable', () => {
  for (const code of ['23505', '23502', '22P02', '22003', '42601', '42P01', '57014']) {
    assert.equal(isUnavailable(withCode(code)), false, code);
  }
  assert.equal(isUnavailable(new TypeError('bug')), false);
  assert.equal(isUnavailable('not an error'), false);
});

test('sqlstateOf reads a five-character SQLSTATE and nothing else', () => {
  assert.equal(sqlstateOf(withCode('23505')), '23505');
  assert.equal(sqlstateOf(withCode('ECONNREFUSED')), null);
  assert.equal(sqlstateOf(new Error('x')), null);
});

test('databaseErrors marks a failed query with its class, and passes a callback error through', async () => {
  const db: Db = {
    query: () => Promise.reject(withCode('23505')),
    transaction: (fn) => fn(db),
    close: () => Promise.resolve(),
  };
  const wrapped = databaseErrors(db);
  const error: unknown = await wrapped.query('select 1').catch((e: unknown) => e);
  assert.ok(error instanceof DatabaseError);
  assert.equal(error.unavailable, false);
  assert.equal(error.sqlstate, '23505');
  const bug = new TypeError('bug');
  await assert.rejects(
    wrapped.transaction(() => Promise.reject(bug)),
    (e) => e === bug,
  );
});

test('databaseErrors marks a transaction that cannot begin as unavailable', async () => {
  const db: Db = {
    query: () => Promise.resolve({ rows: [] }),
    transaction: () => Promise.reject(new Error('timeout exceeded when trying to connect')),
    close: () => Promise.resolve(),
  };
  const error: unknown = await databaseErrors(db)
    .transaction(() => Promise.resolve(1))
    .catch((e: unknown) => e);
  assert.ok(error instanceof DatabaseError);
  assert.equal(error.unavailable, true);
});
