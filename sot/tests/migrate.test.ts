import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createPgliteDb } from '../src/db/pglite.ts';
import { migrate } from '../src/db/migrate.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('migrate applies the core migration once, and the epoch is a UUID', async () => {
  const db = await createPgliteDb();
  try {
    assert.deepEqual(await migrate(db), ['core/0001_core.sql']);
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
