import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { createPgliteDb } from '../src/db/pglite.ts';
import { migrate } from '../src/db/migrate.ts';

const CORE_DIR = fileURLToPath(new URL('../migrations/core', import.meta.url));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('migrate applies the shipped migrations once, core first, and the epoch is a UUID', async () => {
  const db = await createPgliteDb();
  try {
    assert.deepEqual(await migrate(db), [
      'core/0001_core.sql',
      'airfields/0001_airfields.sql',
      'airspaces/0001_airspaces.sql',
      'approaches/0001_approaches.sql',
      'bookings/0001_bookings.sql',
      'bookings/0002_blocks.sql',
      'charts/0001_charts.sql',
      'flight-plans/0001_flight_plans.sql',
      'flight-plans/0002_open_plan_callsign.sql',
      'frequencies/0001_frequencies.sql',
      'points/0001_points_published.sql',
      'routes/0001_routes_stereo.sql',
      'sim/0001_sim.sql',
      'sim/0002_weather.sql',
      'theaters/0001_theaters.sql',
      'units/0001_units.sql',
      'weapons/0001_weapons.sql',
      'weather/0001_weather.sql',
      'weather/0002_documents.sql',
    ]);
    assert.deepEqual(await migrate(db), []);
    const { rows } = await db.query<{ value: string }>("select value from sot_core.meta where key='epoch'");
    const [row] = rows;
    assert.ok(row !== undefined && rows.length === 1);
    assert.equal(row.value.length, 36);
    assert.match(row.value, UUID);
  } finally {
    await db.close();
  }
});

test('a migration with a syntax error rejects naming the file, and is not recorded', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sot-migrate-'));
  const db = await createPgliteDb();
  try {
    await mkdir(join(dir, 'demo'));
    await writeFile(join(dir, 'demo', '0001_ok.sql'), 'create schema sot_demo; create table sot_demo.t (id int);');
    await writeFile(join(dir, 'demo', '0002_broken.sql'), 'create tabel sot_demo.u (id int);');
    await writeFile(join(dir, 'demo', 'notes.txt'), 'not a migration');
    await assert.rejects(migrate(db, dir), /demo\/0002_broken\.sql/);
    const { rows } = await db.query<{ name: string }>('select name from sot_core.migrations order by name');
    assert.deepEqual(rows, [{ name: 'demo/0001_ok.sql' }]);
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('migrations run in path order across schemas', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sot-migrate-'));
  const db = await createPgliteDb();
  try {
    await mkdir(join(dir, 'b'));
    await mkdir(join(dir, 'a'));
    await writeFile(join(dir, 'b', '0001_x.sql'), 'select 1;');
    await writeFile(join(dir, 'a', '0002_y.sql'), 'select 1;');
    await writeFile(join(dir, 'a', '0001_z.sql'), 'select 1;');
    assert.deepEqual(await migrate(db, dir), ['a/0001_z.sql', 'a/0002_y.sql', 'b/0001_x.sql']);
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('core migrations run before a schema named before core', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sot-migrate-'));
  const db = await createPgliteDb();
  try {
    await cp(CORE_DIR, join(dir, 'core'), { recursive: true });
    await mkdir(join(dir, 'airspace'));
    await writeFile(join(dir, 'airspace', '0001_x.sql'), "insert into sot_core.topics (topic) values ('airspace.x');");
    assert.deepEqual(await migrate(db, dir), ['core/0001_core.sql', 'airspace/0001_x.sql']);
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a .sql file not named NNNN_*.sql is an error naming it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sot-migrate-'));
  const db = await createPgliteDb();
  try {
    await mkdir(join(dir, 'demo'));
    await writeFile(join(dir, 'demo', '0001_ok.sql'), 'select 1;');
    await writeFile(join(dir, 'demo', 'add-table.sql'), 'select 1;');
    await assert.rejects(migrate(db, dir), /demo\/add-table\.sql/);
    const { rows } = await db.query('select name from sot_core.migrations');
    assert.deepEqual(rows, []);
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
});
