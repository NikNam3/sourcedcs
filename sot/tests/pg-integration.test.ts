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
import { createAirfieldsDomain } from '../src/domains/airfields/domain.ts';
import { createAirspacesDomain } from '../src/domains/airspaces/domain.ts';
import { createBookingsDomain } from '../src/domains/bookings/domain.ts';
import { createFlightPlansDomain } from '../src/domains/flight-plans/domain.ts';
import type { Domain, ItemDef } from '../src/domains/registry.ts';
import { createTheatersDomain } from '../src/domains/theaters/domain.ts';
import { createWeaponsDomain } from '../src/domains/weapons/domain.ts';
import { MOAE } from './helpers/airspace-records.ts';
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
    apply: async (tx, value, ctx) => {
      await delay(RACE_PAUSE_MS);
      return inner.apply(tx, value, ctx);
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
    const domain = createBookingsDomain({ now: () => NOW });
    await withMoa(db);
    const seed = { op: 'book', booking: { ...BOOKING, startUtc: BOOKING.endUtc, endUtc: '2026-11-30T17:00:00.000Z' } };
    assert.deepEqual(await twoAtOnce(db, domain, 'airspace', seed, { op: 'book', booking: BOOKING }), [200, 409]);
    assert.equal(await count(db, 'sot_bookings.airspace'), 2);
  }),
);

// The area-row races (DES-SSOT-P05-AIRSPACE §5.4): a booking and a change of its area at once, on two topics, so only
// the area row's lock orders them. Whichever is first is accepted, and the other sees it.
async function bookAndChangeAtOnce(
  db: Db,
  first: 'book' | 'change',
  change: unknown,
): Promise<{ book: number; change: number }> {
  const airspaces = createAirspacesDomain({ now: () => NOW });
  const bookings = createBookingsDomain({ now: () => NOW });
  await withMoa(db);
  const item = bookings.items['airspace'] ?? assert.fail('bookings has no item airspace');
  const [booked, changed] = await Promise.all([
    submitChange(db, {
      domain: 'bookings',
      item: 'airspace',
      def: (first === 'book' ? holding : late)(item),
      app: 'crc-sync',
      actor: ACTOR,
      body: { op: 'book', booking: BOOKING },
      hub: QUIET_HUB,
    }),
    sendAll(db, airspaces, change, (first === 'change' ? holding : late)(itemAll(airspaces))),
  ]);
  return { book: booked.status, change: changed.status };
}

const LOWER = { op: 'put', key: 'Syria/MOAE', record: { ...MOAE, ceiling: { value: 120, unit: 'FL' } } };
const DELETE = { op: 'delete', key: 'Syria/MOAE' };

for (const [what, change, tooLate] of [
  ['a lower ceiling', LOWER, 400],
  ['a delete', DELETE, 404],
] as const) {
  test(`Postgres: a booking first, then ${what} of its area, gives 200 and 409`, { skip }, () =>
    withFreshDatabase(async (db) => {
      assert.deepEqual(await bookAndChangeAtOnce(db, 'book', change), { book: 200, change: 409 });
    }),
  );
  test(`Postgres: ${what} of an area first, then a booking of it, gives 200 and a refusal`, { skip }, () =>
    withFreshDatabase(async (db) => {
      assert.deepEqual(await bookAndChangeAtOnce(db, 'change', change), { book: tooLate, change: 200 });
    }),
  );
}

// The theater-row races: a theater change and an airfield put for that theater at once, on two topics, so only the
// theater row's lock orders them. The first send holds its lock until it commits (its pause comes after its apply);
// the second starts during that pause.
const SYRIA = { utcOffsetHours: 3, transitionAltFt: 10000 };
const INCIRLIK = {
  theater: 'Syria',
  dcsId: 16,
  dcsName: 'Incirlik',
  aliases: [],
  icao: 'LTAG',
  icaoKind: 'ICAO',
  source: 'icao.json',
};

function itemAll(domain: Domain): ItemDef {
  return domain.items['all'] ?? assert.fail(`${domain.name} has no item all`);
}

function sendAll(db: Db, domain: Domain, body: unknown, def = itemAll(domain)) {
  return submitChange(db, { domain: domain.name, item: 'all', def, app: 'admin', actor: ACTOR, body, hub: QUIET_HUB });
}

// Holds the locks it took: the pause is after the apply, before the commit.
function holding(def: ItemDef): ItemDef {
  return {
    ...def,
    apply: async (tx, value, ctx) => {
      const outcome = await def.apply(tx, value, ctx);
      await delay(RACE_PAUSE_MS);
      return outcome;
    },
  };
}

// Starts once the first send holds its locks.
function late(def: ItemDef): ItemDef {
  return {
    ...def,
    apply: async (tx, value, ctx) => {
      await delay(RACE_PAUSE_MS / 4);
      return def.apply(tx, value, ctx);
    },
  };
}

// A Syria record, and a second pool connection open, so neither send waits for one.
async function withSyria(db: Db): Promise<void> {
  assert.equal((await sendAll(db, createTheatersDomain(), { op: 'put', key: 'Syria', record: SYRIA })).status, 200);
  await Promise.all([db.query('select pg_sleep(0.05)'), db.query('select pg_sleep(0.05)')]);
}

// Syria with MOAE, 5000 MSL to FL250.
async function withMoa(db: Db): Promise<void> {
  await withSyria(db);
  const put = { op: 'put', key: 'Syria/MOAE', record: MOAE };
  assert.equal((await sendAll(db, createAirspacesDomain({ now: () => NOW }), put)).status, 200);
}

const BOOKING = {
  airspaceRef: { theater: 'Syria', airspaceId: 'MOAE' },
  startUtc: '2026-11-30T14:00:00.000Z',
  endUtc: '2026-11-30T16:00:00.000Z',
  floor: null,
  ceiling: { value: 150, unit: 'FL' },
  bookedBy: BY,
};

async function orphans(db: Db): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `select count(*)::int as n from sot_airfields.airfields a
     where not exists (select 1 from sot_theaters.theaters t where t.key = a.record->>'theater')`,
  );
  return rows[0]?.n ?? -1;
}

// Either order gives one 200 and one 409, and never an airfield without its theater.
async function deleteAndPutAtOnce(db: Db, first: 'delete' | 'put'): Promise<Record<string, number>> {
  const theaters = createTheatersDomain();
  const airfields = createAirfieldsDomain();
  await withSyria(db);
  const [deleted, put] = await Promise.all([
    sendAll(db, theaters, { op: 'delete', key: 'Syria' }, (first === 'delete' ? holding : late)(itemAll(theaters))),
    sendAll(
      db,
      airfields,
      { op: 'put', key: 'Syria/16', record: INCIRLIK },
      (first === 'put' ? holding : late)(itemAll(airfields)),
    ),
  ]);
  return { delete: deleted.status, put: put.status, orphans: await orphans(db) };
}

test('Postgres: a theater delete first, then an airfield put for it, gives 200 and 409, and no orphan', { skip }, () =>
  withFreshDatabase(async (db) => {
    assert.deepEqual(await deleteAndPutAtOnce(db, 'delete'), { delete: 200, put: 409, orphans: 0 });
  }),
);

test('Postgres: an airfield put first, then a theater delete, gives 200 and 409, and no orphan', { skip }, () =>
  withFreshDatabase(async (db) => {
    assert.deepEqual(await deleteAndPutAtOnce(db, 'put'), { delete: 409, put: 200, orphans: 0 });
  }),
);

// The put's lock is FOR KEY SHARE, which a theater put (an update of the record, not the key) does not block.
test('Postgres: an airfield put does not wait for a theater put of its theater', { skip }, () =>
  withFreshDatabase(async (db) => {
    const theaters = createTheatersDomain();
    const airfields = createAirfieldsDomain();
    await withSyria(db);
    const done: string[] = [];
    await Promise.all([
      sendAll(
        db,
        theaters,
        { op: 'put', key: 'Syria', record: { ...SYRIA, utcOffsetHours: 2 } },
        holding(itemAll(theaters)),
      ).then((result) => done.push(`theater ${String(result.status)}`)),
      sendAll(db, airfields, { op: 'put', key: 'Syria/16', record: INCIRLIK }, late(itemAll(airfields))).then(
        (result) => done.push(`airfield ${String(result.status)}`),
      ),
    ]);
    assert.deepEqual(done, ['airfield 200', 'theater 200']);
  }),
);

// The same for weapons: a dcs-names put locks its codes row for key share, which a codes put does not block.
test('Postgres: a dcs-names put does not wait for a codes put of its code', { skip }, () =>
  withFreshDatabase(async (db) => {
    const weapons = createWeaponsDomain();
    const item = (name: string) => weapons.items[name] ?? assert.fail(`weapons has no item ${name}`);
    const send = (name: string, body: unknown, def = item(name)) =>
      submitChange(db, { domain: 'weapons', item: name, def, app: 'admin', actor: ACTOR, body, hub: QUIET_HUB });
    const code = { name: 'AGM-65D', full: 'AGM-65D Maverick', cat: 'agm' };
    assert.equal((await send('codes', { op: 'put', key: '65D', record: code })).status, 200);
    await Promise.all([db.query('select pg_sleep(0.05)'), db.query('select pg_sleep(0.05)')]);
    const done: string[] = [];
    await Promise.all([
      send('codes', { op: 'put', key: '65D', record: { ...code, name: 'AGM-65' } }, holding(item('codes'))).then(
        (result) => done.push(`codes ${String(result.status)}`),
      ),
      send(
        'dcs-names',
        { op: 'put', key: 'AGM-65D', record: { cat: 'agm', code: '65D' } },
        late(item('dcs-names')),
      ).then((result) => done.push(`dcs-names ${String(result.status)}`)),
    ]);
    assert.deepEqual(done, ['dcs-names 200', 'codes 200']);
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
