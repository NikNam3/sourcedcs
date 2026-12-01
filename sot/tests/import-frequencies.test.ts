// tools/import-frequencies.ts against the app on PGlite (DES-SSOT-P05-FREQ §7), reading copies of prod's two state
// files and the Incirlik facility file's SFA pool (tests/fixtures/frequencies/, prod's shape with §7's values): the 19
// records go in through the HTTP API as app admin, a second run refuses before it sends anything, --resume finishes a
// stopped run and refuses a stored record that differs, and a row the mapping does not name stops the tool first.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const NOW = new Date('2026-12-01T12:00:00.000Z');
const TOOL = fileURLToPath(new URL('../tools/import-frequencies.ts', import.meta.url));
const FIXTURES = fileURLToPath(new URL('./fixtures/frequencies', import.meta.url));
const FILES = {
  efsp: join(FIXTURES, 'efsp-frequencies.json'),
  apt: join(FIXTURES, 'apt-config.json'),
  facility: join(FIXTURES, 'efsp-facility-incirlik.json'),
};

// §7's table: what the fixture must give.
const EXPECTED: Record<string, number> = {
  'CVN-72/APP1': 339.5,
  'CVN-72/APP2': 339.6,
  'CVN-72/DEP': 315.5,
  'CVN-72/MRSHL': 377.2,
  'CVN-72/PFLY': 307.5,
  'LTAA/CTR': 380.25,
  'LTAG/ATIS': 377.475,
  'LTAG/ATIS-VHF': 129.75,
  'LTAG/CD': 372.45,
  'LTAG/GND': 371.35,
  'LTAG/OPS': 323.3,
  'LTAG/PAR': 282.5,
  'LTAG/RAPCON': 362.3,
  'LTAG/SFA-1': 232.1,
  'LTAG/SFA-2': 233.1,
  'LTAG/SFA-3': 234.1,
  'LTAG/SFA-4': 235.1,
  'LTAG/SFA-5': 236.1,
  'LTAG/TWR': 233.95,
};

type Row = { key: string; record: Record<string, unknown> };
type Files = typeof FILES;

// The two state files' shapes, for the tests that edit a copy.
type StateEntry = { mhz: number; setAt: number; setBy: string };
type Labels = Record<string, Record<string, StateEntry>>;
type EfspFacility = { positions?: Labels; sfa?: Record<string, StateEntry>; added?: EfspFacility };
type EfspFile = { facilities: Record<string, EfspFacility>; persistedWallAt?: number };
type AptFile = Record<string, { freq?: string; vhfFreq?: string; rwy?: string }>;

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
  { files = FILES, flags = [] }: { files?: Files; flags?: string[] } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const env = { ...process.env, SOT_URL: baseUrl, SOT_KEY_ADMIN: 'adm', SOT_ACTOR_NAME: 'import test' };
  const args = [TOOL, ...flags, '--efsp', files.efsp, '--apt', files.apt, '--facility', files.facility];
  try {
    const { stdout, stderr } = await run(process.execPath, args, { env, maxBuffer: 1 << 20 });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

async function read(baseUrl: string): Promise<Row[]> {
  const response = await fetch(`${baseUrl}/v1/frequencies/all`, { headers: { authorization: 'Bearer adm' } });
  const answer = (await response.json()) as { state: string; value: Row[] };
  assert.equal(answer.state, 'OK');
  return answer.value;
}

async function put(baseUrl: string, key: string, mhz: number): Promise<void> {
  const response = await fetch(`${baseUrl}/v1/frequencies/all`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer adm',
      'content-type': 'application/json',
      'x-sot-actor': JSON.stringify({ sub: null, name: 'import test' }),
    },
    body: JSON.stringify({ op: 'put', key, record: { mhz } }),
  });
  assert.equal(response.status, 200, await response.text());
}

function mhzByKey(rows: Row[]): Record<string, unknown> {
  return Object.fromEntries(rows.map((row) => [row.key, row.record['mhz']]));
}

function facilityOf(efsp: EfspFile, id: string): EfspFacility {
  const facility = efsp.facilities[id];
  assert.ok(facility !== undefined, id);
  return facility;
}

/** Copies of the fixtures with `edit` applied to the parsed files; `fn` gets the copies' paths. */
async function withEditedFiles(
  edit: (files: { efsp: EfspFile; apt: AptFile }) => void,
  fn: (files: Files) => Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'sot-import-freq-'));
  try {
    const parsed = {
      efsp: JSON.parse(readFileSync(FILES.efsp, 'utf8')) as EfspFile,
      apt: JSON.parse(readFileSync(FILES.apt, 'utf8')) as AptFile,
    };
    edit(parsed);
    const files = { efsp: join(dir, 'efsp.json'), apt: join(dir, 'apt.json'), facility: FILES.facility };
    writeFileSync(files.efsp, JSON.stringify(parsed.efsp));
    writeFileSync(files.apt, JSON.stringify(parsed.apt));
    await fn(files);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('imports the 19 records of the fixture', { timeout: 120_000 }, () =>
  withApp(async (baseUrl) => {
    const result = await importInto(baseUrl);
    assert.equal(result.stderr, '');
    assert.equal(result.code, 0);
    assert.equal(result.stdout, 'frequencies.all 19\n');
    const rows = await read(baseUrl);
    assert.equal(rows.length, 19);
    assert.deepEqual(mhzByKey(rows), EXPECTED);
    const gnd = rows.find((row) => row.key === 'LTAG/GND');
    assert.equal(gnd?.record['setBy'], 'import test', 'stamped by the SOT for the actor');
  }),
);

test('refuses when the item holds a record, and sends nothing', { timeout: 120_000 }, () =>
  withApp(async (baseUrl, db) => {
    await put(baseUrl, 'LTAG/GND', 371.35);
    const audit = await count(db, 'sot_core.audit');
    const result = await importInto(baseUrl);
    assert.equal(result.code, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /frequencies\.all already holds records \(1\)/);
    assert.equal(await count(db, 'sot_core.audit'), audit, 'nothing sent');
  }),
);

test('--resume finishes and refuses a differing record', { timeout: 120_000 }, async () => {
  await withApp(async (baseUrl) => {
    await put(baseUrl, 'LTAG/GND', 371.35);
    await put(baseUrl, 'CVN-72/DEP', 315.5);
    const resumed = await importInto(baseUrl, { flags: ['--resume'] });
    assert.equal(resumed.stderr, '');
    assert.equal(resumed.code, 0);
    assert.equal(resumed.stdout, 'frequencies.all 19\n');
    assert.deepEqual(mhzByKey(await read(baseUrl)), EXPECTED);
  });
  await withApp(async (baseUrl, db) => {
    await put(baseUrl, 'LTAG/TWR', 243);
    await put(baseUrl, 'LTAG/XTRA', 250);
    const audit = await count(db, 'sot_core.audit');
    const resumed = await importInto(baseUrl, { flags: ['--resume'] });
    assert.equal(resumed.code, 2);
    assert.equal(resumed.stdout, '');
    assert.match(resumed.stderr, /frequencies\.all LTAG\/TWR: stored 243, the files give 233\.95/);
    assert.match(resumed.stderr, /frequencies\.all LTAG\/XTRA: stored, but not in the files/);
    assert.equal(await count(db, 'sot_core.audit'), audit, 'nothing sent');
  });
});

test('an unmapped row stops before any put', { timeout: 120_000 }, () =>
  withApp(async (baseUrl, db) =>
    withEditedFiles(
      ({ efsp }) => {
        const ctr = facilityOf(efsp, 'CENTER').added?.positions?.['CTR'];
        assert.ok(ctr !== undefined);
        ctr['LTFB'] = { mhz: 380.5, setAt: 1, setBy: 'x' };
        facilityOf(efsp, 'INCIRLIK').sfa = { spare: { mhz: 240.1, setAt: 1, setBy: 'x' } };
      },
      async (files) => {
        const audit = await count(db, 'sot_core.audit');
        const result = await importInto(baseUrl, { files });
        assert.equal(result.code, 2);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /CENTER\/CTR\/LTFB: not in the mapping/);
        assert.match(result.stderr, /INCIRLIK SFA spare: not in the mapping/);
        assert.equal(await count(db, 'sot_core.audit'), audit, 'nothing sent');
        assert.equal((await read(baseUrl)).length, 0);
      },
    ),
  ),
);

test(
  "the state file's SFA value wins, an added Rack maps too, and an empty ATIS gives no record",
  {
    timeout: 120_000,
  },
  () =>
    withApp(async (baseUrl) =>
      withEditedFiles(
        ({ efsp, apt }) => {
          const incirlik = facilityOf(efsp, 'INCIRLIK');
          incirlik.sfa = { 'freq-2': { mhz: 243.1, setAt: 1, setBy: 'x' } };
          incirlik.added = { ...incirlik.added, sfa: { 'freq-6': { mhz: 244.1, setAt: 1, setBy: 'x' } } };
          const ltag = apt['LTAG'];
          assert.ok(ltag !== undefined);
          ltag.vhfFreq = '';
          apt['LTAF'] = { freq: '251.000', vhfFreq: '', rwy: '' };
        },
        async (files) => {
          const result = await importInto(baseUrl, { files });
          assert.equal(result.stderr, '');
          assert.equal(result.code, 0);
          const rest = Object.fromEntries(Object.entries(EXPECTED).filter(([key]) => key !== 'LTAG/ATIS-VHF'));
          assert.deepEqual(mhzByKey(await read(baseUrl)), {
            ...rest,
            'LTAG/SFA-2': 243.1,
            'LTAG/SFA-6': 244.1,
            'LTAF/ATIS': 251,
          });
        },
      ),
    ),
);
