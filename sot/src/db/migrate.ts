// The migration runner: applies every <schema>/<NNNN>_*.sql not yet in sot_core.migrations, core/ first and then
// the other schemas in path order, each in its own transaction, and returns the names it applied.
// A .sql file in a schema directory that does not match NNNN_*.sql is an error, never skipped.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Db } from './db.ts';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations', import.meta.url));
const MIGRATION_FILE = /^\d{4}_.+\.sql$/;
const CORE_SCHEMA = 'core';

export class MigrationError extends Error {
  readonly file: string;
  constructor(file: string, cause: unknown) {
    super(`migration ${file} failed: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'MigrationError';
    this.file = file;
  }
}

export async function migrate(db: Db, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  await db.query(
    'create schema if not exists sot_core; ' +
      'create table if not exists sot_core.migrations ' +
      '(name text primary key, applied_at timestamptz not null default now());',
  );
  const { rows } = await db.query<{ name: string }>('select name from sot_core.migrations');
  const applied = new Set(rows.map((row) => row.name));
  const pending = (await listMigrations(dir)).filter((name) => !applied.has(name));
  for (const name of pending) {
    const sql = await readFile(join(dir, name), 'utf8');
    try {
      await db.transaction(async (tx) => {
        await tx.query(sql);
        await tx.query('insert into sot_core.migrations (name) values ($1)', [name]);
      });
    } catch (error) {
      throw new MigrationError(name, error);
    }
  }
  return pending;
}

async function listMigrations(dir: string): Promise<string[]> {
  const names: string[] = [];
  for (const schema of await readdir(dir, { withFileTypes: true })) {
    if (!schema.isDirectory()) continue;
    for (const file of await readdir(join(dir, schema.name))) {
      if (!file.endsWith('.sql')) continue;
      const name = `${schema.name}/${file}`;
      if (!MIGRATION_FILE.test(file)) {
        throw new Error(`migration ${name} is not named NNNN_<name>.sql`);
      }
      names.push(name);
    }
  }
  // The other schemas build on sot_core, so core/ runs first whatever the others are called.
  const isCore = (name: string): boolean => name.startsWith(`${CORE_SCHEMA}/`);
  return [...names.filter(isCore).sort(), ...names.filter((name) => !isCore(name)).sort()];
}
