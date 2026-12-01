// tools/import-reference.ts against the app on PGlite, reading the real refdata/ (read only): every record goes in
// through the HTTP API and the domains' rules, and a second run refuses before it sends anything. --resume finishes an
// import that stopped part way, and refuses a stored record that is not the file's.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { createApp } from '../src/app.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { servedRegistry } from '../src/domains/served.ts';
import { BASE_ENV } from './helpers/env.ts';
import { count } from './helpers/pipeline-cases.ts';

const run = promisify(execFile);

const ENV = { ...BASE_ENV, SOT_KEY_ADMIN: 'adm' };
const NOW = new Date('2026-11-30T12:00:00.000Z');
const TOOL = fileURLToPath(new URL('../tools/import-reference.ts', import.meta.url));
const REFDATA = fileURLToPath(new URL('../../refdata', import.meta.url));

type Row = { key: string; record: Record<string, unknown> };

function airfieldsInFiles(): number {
  const dir = join(REFDATA, 'airfields');
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .reduce((sum, name) => {
      const file = JSON.parse(readFileSync(join(dir, name), 'utf8')) as { airfields: unknown[] };
      return sum + file.airfields.length;
    }, 0);
}

async function withApp(fn: (baseUrl: string, db: Db) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  let server: Server | undefined;
  try {
    await migrate(db);
    server = createApp({
      env: ENV,
      db,
      registry: servedRegistry(
        { name: 'sim', items: {} },
        () => NOW,
        () => null,
      ),
    }).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server?.once('listening', resolve));
    await fn(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, db);
  } finally {
    if (server !== undefined) {
      server.closeAllConnections();
      await new Promise<void>((resolve) =>
        server?.close(() => {
          resolve();
        }),
      );
    }
    await db.close();
  }
}

async function importInto(
  baseUrl: string,
  dir = REFDATA,
  flags: string[] = [],
): Promise<{ code: number; stdout: string; stderr: string }> {
  const env = { ...process.env, SOT_URL: baseUrl, SOT_KEY_ADMIN: 'adm', SOT_ACTOR_NAME: 'import test' };
  try {
    const { stdout, stderr } = await run(process.execPath, [TOOL, ...flags, dir], { env, maxBuffer: 1 << 20 });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

async function read(baseUrl: string, domain: string, item: string): Promise<Row[]> {
  const response = await fetch(`${baseUrl}/v1/${domain}/${item}`, { headers: { authorization: 'Bearer adm' } });
  const answer = (await response.json()) as { state: string; value: Row[] };
  assert.equal(answer.state, 'OK');
  return answer.value;
}

async function put(baseUrl: string, domain: string, item: string, key: string, record: unknown): Promise<void> {
  const response = await fetch(`${baseUrl}/v1/${domain}/${item}`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer adm',
      'content-type': 'application/json',
      'x-sot-actor': JSON.stringify({ sub: null, name: 'import test' }),
    },
    body: JSON.stringify({ op: 'put', key, record }),
  });
  assert.equal(response.status, 200, await response.text());
}

function theatersInFile(): [string, Record<string, unknown>][] {
  const file = JSON.parse(readFileSync(join(REFDATA, 'theaters.json'), 'utf8')) as {
    theaters: Record<string, Record<string, unknown>>;
  };
  return Object.entries(file.theaters);
}

test('importing refdata/ puts every record, and a second run refuses and sends nothing', { timeout: 300_000 }, () =>
  withApp(async (baseUrl, db) => {
    const first = await importInto(baseUrl);
    assert.equal(first.stderr, '');
    assert.equal(first.code, 0);
    const airfields = airfieldsInFiles();
    assert.equal(
      first.stdout,
      [
        'theaters.all 14',
        `airfields.all ${String(airfields)}`,
        'weapons.codes 47',
        'weapons.dcs-names 44',
        'weapons.all 1265',
        'units.all 9',
        '',
      ].join('\n'),
    );

    assert.equal((await read(baseUrl, 'theaters', 'all')).length, 14);
    const fields = await read(baseUrl, 'airfields', 'all');
    assert.equal(fields.length, airfields);
    assert.deepEqual(
      fields.find((row) => row.key === 'Syria/1'),
      {
        key: 'Syria/1',
        record: {
          theater: 'Syria',
          dcsId: 1,
          dcsName: 'Abu al-Duhur',
          aliases: [],
          icao: 'OS57',
          icaoKind: 'PSEUDO',
          source: 'SSOT-refdata-resolutions §2',
        },
      },
    );
    assert.equal((await read(baseUrl, 'weapons', 'all')).length, 1265);
    const codes = await read(baseUrl, 'weapons', 'codes');
    assert.deepEqual(
      codes.find((row) => row.key === '3'),
      { key: '3', record: { name: 'LAU-3', full: 'LAU-3 (19× Hydra 70mm)', cat: 'rkt' } },
    );
    assert.deepEqual(
      (await read(baseUrl, 'weapons', 'dcs-names')).find((row) => row.key === 'AIM-120C'),
      { key: 'AIM-120C', record: { cat: 'fox3', code: null } },
    );
    const units = await read(baseUrl, 'units', 'all');
    assert.equal(units.length, 9);
    const sa5 = units.find((row) => row.key === 'SAM/SA-5');
    assert.deepEqual([sa5?.record['kind'], sa5?.record['priority']], ['SAM', 0]);
    assert.deepEqual(
      units.map((row) => row.record['priority']).sort((a, b) => Number(a) - Number(b)),
      [0, 10, 20, 30, 40, 50, 60, 70, 80],
    );

    const audit = await count(db, 'sot_core.audit');
    const second = await importInto(baseUrl);
    assert.equal(second.code, 2);
    assert.equal(second.stdout, '');
    assert.match(second.stderr, /theaters\.all already holds records/);
    assert.equal(await count(db, 'sot_core.audit'), audit, 'the second run sent nothing');
  }),
);

test('the import stops at the first refusal and names the key', { timeout: 120_000 }, () =>
  withApp(async (baseUrl) => {
    const dir = mkdtempSync(join(tmpdir(), 'sot-import-'));
    try {
      cpSync(REFDATA, dir, { recursive: true });
      const path = join(dir, 'airfields', 'Syria.json');
      const file = JSON.parse(readFileSync(path, 'utf8')) as { airfields: Record<string, unknown>[] };
      const second = file.airfields[1];
      assert.ok(second !== undefined);
      second['icaoKind'] = 'NONE';
      writeFileSync(path, JSON.stringify(file));

      const result = await importInto(baseUrl, dir);
      assert.equal(result.code, 1);
      assert.equal(result.stdout, '');
      assert.match(
        result.stderr,
        new RegExp(`^airfields\\.all Syria/${String(second['dcsId'])}: 400 invalid body: icao must be null`),
      );
      assert.equal((await read(baseUrl, 'weapons', 'codes')).length, 0, 'nothing after the refusal was sent');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }),
);

test('a partly filled item: a plain run refuses and sends nothing, --resume finishes it', { timeout: 300_000 }, () =>
  withApp(async (baseUrl, db) => {
    const [first, second] = theatersInFile();
    assert.ok(first !== undefined && second !== undefined);
    await put(baseUrl, 'theaters', 'all', ...first);
    await put(baseUrl, 'theaters', 'all', ...second);
    const audit = await count(db, 'sot_core.audit');

    const plain = await importInto(baseUrl);
    assert.equal(plain.code, 2);
    assert.equal(plain.stdout, '');
    assert.match(plain.stderr, /theaters\.all already holds records \(2\)/);
    assert.equal(await count(db, 'sot_core.audit'), audit, 'the plain run sent nothing');

    const resumed = await importInto(baseUrl, REFDATA, ['--resume']);
    assert.equal(resumed.stderr, '');
    assert.equal(resumed.code, 0);
    assert.match(resumed.stdout, /^theaters\.all 14\n/);
    assert.equal((await read(baseUrl, 'theaters', 'all')).length, 14);
    assert.equal((await read(baseUrl, 'units', 'all')).length, 9);
  }),
);

test('--resume refuses a stored record that differs from the file and sends nothing', { timeout: 120_000 }, () =>
  withApp(async (baseUrl, db) => {
    const [first] = theatersInFile();
    assert.ok(first !== undefined);
    const [key, record] = first;
    await put(baseUrl, 'theaters', 'all', key, { ...record, transitionAltFt: 12000 });
    const audit = await count(db, 'sot_core.audit');

    const resumed = await importInto(baseUrl, REFDATA, ['--resume']);
    assert.equal(resumed.code, 2);
    assert.equal(resumed.stdout, '');
    assert.match(resumed.stderr, new RegExp(`theaters\\.all ${key}: stored record differs`));
    assert.equal(await count(db, 'sot_core.audit'), audit, 'nothing sent');
  }),
);
