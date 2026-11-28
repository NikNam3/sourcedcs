// The change pipeline against real Postgres, where transactions do run concurrently (PGlite serialises them).
// Skipped unless SOT_TEST_PG_URL names a server whose user may create databases (a throwaway container): each
// test creates its own database sot_test_<random>, migrates it, and drops it afterwards.

import { randomBytes } from 'node:crypto';
import { test } from 'node:test';

import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgDb } from '../src/db/pg.ts';
import { createNotesTable } from './helpers/fake-domain.ts';
import { assertConcurrentSendsGetDistinctSeqs, assertFailureHalfwayLeavesNothing } from './helpers/pipeline-cases.ts';

const serverUrl = process.env['SOT_TEST_PG_URL'];
const skip = serverUrl === undefined || serverUrl === '' ? 'SOT_TEST_PG_URL is not set' : false;

async function withFreshDatabase(fn: (db: Db) => Promise<void>): Promise<void> {
  if (serverUrl === undefined) throw new Error('SOT_TEST_PG_URL is not set');
  const name = `sot_test_${randomBytes(6).toString('hex')}`;
  const admin = createPgDb(serverUrl);
  try {
    await admin.query(`create database ${name}`);
    const url = new URL(serverUrl);
    url.pathname = `/${name}`;
    const db = createPgDb(url.toString());
    try {
      await migrate(db);
      await createNotesTable(db);
      await fn(db);
    } finally {
      await db.close();
      await admin.query(`drop database ${name}`);
    }
  } finally {
    await admin.close();
  }
}

test('Postgres: 20 concurrent sends on one topic get the seqs 1..20', { skip }, () =>
  withFreshDatabase(assertConcurrentSendsGetDistinctSeqs),
);

test('Postgres: an apply that throws halfway leaves nothing of the change', { skip }, () =>
  withFreshDatabase(assertFailureHalfwayLeavesNothing),
);
