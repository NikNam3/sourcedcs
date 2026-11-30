// The change pipeline against real Postgres, where transactions do run concurrently (PGlite serialises them).
// Skipped unless SOT_TEST_PG_URL names a server whose user may create databases (a throwaway container): each
// test creates its own database sot_test_<random>, migrates it, and drops it afterwards.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgDb } from '../src/db/pg.ts';
import { createBookingsDomain } from '../src/domains/bookings/domain.ts';
import { createFlightPlansDomain } from '../src/domains/flight-plans/domain.ts';
import type { Domain, ItemDef } from '../src/domains/registry.ts';
import { createNotesTable } from './helpers/fake-domain.ts';
import {
  ACTOR,
  assertConcurrentSendsGetDistinctSeqs,
  assertFailureHalfwayLeavesNothing,
  count,
  QUIET_HUB,
} from './helpers/pipeline-cases.ts';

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

const NOW = new Date('2026-11-30T12:00:00.000Z');
const BY = { sub: 'u1', name: 'Viper' };
const RACE_PAUSE_MS = 200;

// A first send (seed) makes the topic's row, then two sends of one body go at once from sourcedcs-web: the statuses
// they got, sorted. Without the seed the topic row's insert alone would serialise them; without the open connection
// and the pause before the domain's check, the first would commit before the second began. Either way the row lock
// would go untested.
async function twoAtOnce(db: Db, domain: Domain, item: string, seed: unknown, body: unknown): Promise<number[]> {
  const inner = domain.items[item];
  assert.ok(inner !== undefined);
  const def: ItemDef = {
    ...inner,
    apply: async (tx, value) => {
      await delay(RACE_PAUSE_MS);
      return inner.apply(tx, value);
    },
  };
  const send = (change: unknown) =>
    submitChange(db, {
      domain: domain.name,
      item,
      def,
      app: 'sourcedcs-web',
      actor: ACTOR,
      body: change,
      hub: QUIET_HUB,
    });
  assert.equal((await send(seed)).status, 200);
  // Opens a second pool connection first, so the second send does not wait for one.
  await Promise.all([db.query('select pg_sleep(0.05)'), db.query('select pg_sleep(0.05)')]);
  const results = await Promise.all([send(body), send(body)]);
  return results.map((result) => result.status).sort((a, b) => a - b);
}

test('Postgres: two book sends for one block at once give one 200 and one 409, and one row more', { skip }, () =>
  withFreshDatabase(async (db) => {
    const booking = {
      airspaceRef: { theater: 'Syria', airspaceId: 'R-1' },
      altitudeFt: 20000,
      startUtc: '2026-11-30T14:00:00.000Z',
      endUtc: '2026-11-30T16:00:00.000Z',
      bookedBy: BY,
    };
    const domain = createBookingsDomain({ now: () => NOW });
    const seed = { op: 'book', booking: { ...booking, airspaceRef: { theater: 'Syria', airspaceId: 'R-2' } } };
    assert.deepEqual(await twoAtOnce(db, domain, 'airspace', seed, { op: 'book', booking }), [200, 409]);
    assert.equal(await count(db, 'sot_bookings.airspace'), 2);
  }),
);

test('Postgres: two file sends of one callsign at once give one 200 and one 409, and one row more', { skip }, () =>
  withFreshDatabase(async (db) => {
    const plan = { aircraftId: 'viper11', depAerodrome: 'olba', destAerodrome: 'llbg', submittedBy: BY };
    const domain = createFlightPlansDomain({ now: () => NOW });
    const seed = { op: 'file', plan: { ...plan, aircraftId: 'viper12' } };
    assert.deepEqual(await twoAtOnce(db, domain, 'dd1801', seed, { op: 'file', plan }), [200, 409]);
    assert.equal(await count(db, 'sot_flight_plans.plans'), 2);
  }),
);
