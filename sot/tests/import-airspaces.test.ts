// tools/import-airspaces.ts against the app on PGlite (DES-SSOT-P05-AIRSPACE §7), reading a Board snapshot in prod's
// shape (tests/fixtures/airspaces/): --list suggests the codes and names what changes on the way; the import sends every
// area as app admin through the domain's own rules, and nothing at all when a code or a value is not settled.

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
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { servedRegistry } from '../src/domains/served.ts';
import { suggestCode } from '../tools/airspaces/codes.ts';
import { BASE_ENV } from './helpers/env.ts';

const run = promisify(execFile);
const TOOL = fileURLToPath(new URL('../tools/import-airspaces.ts', import.meta.url));
const BOARD = fileURLToPath(new URL('./fixtures/airspaces/efsp-board.json', import.meta.url));

const CODES: Record<string, string | null> = {
  'Syria/CVN-72-CCA': null,
  'Syria/LTAG-RAPCON': 'ADANA-MTMA',
  'Syria/LTAG-CZ': 'INCIRLIK-CTR',
  'Syria/R21': 'R-21',
  'Syria/34': 'R-34',
  'Syria/MOAE': 'MOAE',
  'Syria/VR101': 'VR-101',
  'Syria/SYRIA-CENTER': 'ANKARA-FIR',
};

type Obj = Record<string, unknown>;
type Row = { key: string; record: Obj };
type BoardFile = {
  airspaces: { byTheater: Record<string, { airspaceId: string; definition: Obj }[]>; seeded: Record<string, string[]> };
};
type Result = { code: number; stdout: string; stderr: string };
type Tools = {
  list: (board?: string) => Promise<Result>;
  load: (codes: Obj, options?: { board?: string; resume?: boolean }) => Promise<Result>;
  stored: () => Promise<Row[]>;
  send: (domain: string, change: Obj) => Promise<number>;
  /** A copy of the fixture with `edit` applied; its path. */
  board: (edit: (file: BoardFile) => void) => string;
};

async function tool(url: string, args: string[]): Promise<Result> {
  const env = { ...process.env, SOT_URL: url, SOT_KEY_ADMIN: 'adm', SOT_ACTOR_NAME: 'import test' };
  try {
    return { code: 0, ...(await run(process.execPath, [TOOL, ...args], { env })) };
  } catch (error) {
    const { code, stdout, stderr } = error as Result;
    return { code, stdout, stderr };
  }
}

async function withSot(fn: (tools: Tools) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  const dir = mkdtempSync(join(tmpdir(), 'airspaces-'));
  let server: Server | undefined;
  let files = 0;
  const write = (value: unknown): string => {
    const path = join(dir, `${String(files++)}.json`);
    writeFileSync(path, JSON.stringify(value));
    return path;
  };
  try {
    await migrate(db);
    const registry = servedRegistry({ name: 'sim', items: {} }, () => new Date('2026-12-16T12:00:00.000Z'));
    server = createApp({ env: { ...BASE_ENV, SOT_KEY_ADMIN: 'adm' }, db, registry }).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server?.once('listening', resolve));
    const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    const headers = {
      authorization: 'Bearer adm',
      'content-type': 'application/json',
      'x-sot-actor': JSON.stringify({ sub: null, name: 'import test' }),
    };
    const tools: Tools = {
      list: (board = BOARD) => tool(url, ['--list', '--board', board]),
      load: (codes, { board = BOARD, resume = false } = {}) =>
        tool(url, ['--board', board, '--codes', write(codes), ...(resume ? ['--resume'] : [])]),
      stored: async () => {
        const response = await fetch(`${url}/v1/airspaces/all`, { headers });
        return ((await response.json()) as { value: Row[] }).value;
      },
      send: async (domain, change) => {
        const response = await fetch(`${url}/v1/${domain}/all`, {
          method: 'POST',
          headers,
          body: JSON.stringify(change),
        });
        return response.status;
      },
      board: (edit) => {
        const file = JSON.parse(readFileSync(BOARD, 'utf8')) as BoardFile;
        edit(file);
        return write(file);
      },
    };
    const syria = { op: 'put', key: 'Syria', record: { utcOffsetHours: 3, transitionAltFt: 10000 } };
    assert.equal(await tools.send('theaters', syria), 200);
    await fn(tools);
  } finally {
    server?.closeAllConnections();
    server?.close();
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const without = (from: Obj, ...names: string[]): Obj =>
  Object.fromEntries(Object.entries(from).filter(([name]) => !names.includes(name)));

const areasOf = (file: BoardFile) => file.airspaces.byTheater['Syria'] ?? [];

function definitionOf(file: BoardFile, id: string): Obj {
  const area = areasOf(file).find((a) => a.airspaceId === id);
  assert.ok(area !== undefined, id);
  return area.definition;
}

function recordOf(rows: Row[], key: string): Obj {
  const row = rows.find((r) => r.key === key);
  assert.ok(row !== undefined, key);
  return row.record;
}

test('a code is the id when it can be, else the nearest form of it, else "?"', () => {
  const cases: [string, string | null, string][] = [
    ['MOAE', 'MOA', 'MOAE'],
    ['R-21', 'RESTRICTED', 'R-21'],
    ['R21', 'RESTRICTED', 'R-21'],
    ['R21A', 'RESTRICTED', 'R-21A'],
    ['21', 'RESTRICTED', 'R-21'],
    ['12', 'WARNING', 'W-12'],
    ['7-N', 'PROHIBITED', 'P-7-N'],
    ['101', 'VR', 'VR-101'],
    ['3', 'MOA', 'MOA-3'],
    ['12', null, '?'],
    ['A-', 'MOA', '?'],
    ['MOA-WITH-A-VERY-LONG-NAME', 'MOA', '?'],
  ];
  for (const [id, type, code] of cases) assert.equal(suggestCode(id, type), code, id);
});

test('--list prints the codes to check, and names everything that changes on the way', () =>
  withSot(async ({ list, stored }) => {
    const { code, stdout, stderr } = await list();
    assert.equal(code, 0, stderr);
    assert.deepEqual(JSON.parse(stdout), CODES);
    assert.deepEqual(stderr.trim().split('\n'), [
      'Syria/CVN-72-CCA: moves with CVN-72, left out',
      'Syria/LTAG-RAPCON: ceiling 28000 ft is FL280',
      'Syria/R21: ceiling 10000 ft is FL100',
      'Syria/R21: using Facility INCIRLIK is Position OPS',
      'Syria/R21: mission drawing Author/R21 is a polygon',
      'Syria/34: ceiling 28000 ft is FL280',
      'Syria/34: using Position RNG-34 is dropped',
      'Syria/34: control frequency 252 is dropped',
      'Syria/VR101: fix 1 ceiling 12000 ft is FL120',
      'Syria/SYRIA-CENTER: new, from the shipped areas',
    ]);
    assert.deepEqual(await stored(), []);
  }));

test('an area no code fits is listed with "?" and its changes all the same, and is no area left out', () =>
  withSot(async ({ board, list }) => {
    const path = board((file) => {
      for (const id of ['34', 'LTAG-CZ']) definitionOf(file, id)['airspaceId'] = `${id}-`;
      definitionOf(file, 'LTAG-RAPCON')['excludes'] = ['LTAG-CZ-'];
    });
    const { stdout, stderr } = await list(path);
    const codes = JSON.parse(stdout) as Obj;
    assert.deepEqual([codes['Syria/34-'], codes['Syria/LTAG-CZ-']], ['?', '?']);
    assert.match(stderr, /^Syria\/34-: using Position RNG-34 is dropped$/m);
    assert.doesNotMatch(stderr, /excludes LTAG-CZ-/);
  }));

test('the import stores every area with its code, limits and using Position', () =>
  withSot(async ({ load, stored }) => {
    const { code, stdout, stderr } = await load(CODES);
    assert.equal(code, 0, stderr);
    assert.match(stdout, /airspaces\.all 7$/m);
    const rows = await stored();
    assert.deepEqual(
      rows.map((r) => r.key),
      ['ADANA-MTMA', 'ANKARA-FIR', 'INCIRLIK-CTR', 'MOAE', 'R-21', 'R-34', 'VR-101'].map((id) => `Syria/${id}`),
    );
    assert.deepEqual(recordOf(rows, 'Syria/R-21'), {
      theater: 'Syria',
      airspaceId: 'R-21',
      kind: 'AREA',
      type: 'RESTRICTED',
      name: 'Range 21',
      controllingPositionId: 'CTR',
      usingPositionId: 'OPS',
      sourceText: null,
      floor: null,
      ceiling: { value: 100, unit: 'FL' },
      geometry: {
        source: 'POLYGON',
        points: [
          [35, 36],
          [35, 36.5],
          [35.5, 36.5],
          [35.5, 36],
        ],
      },
      boundaryExempt: false,
      workingFrequencyMhz: null,
      origin: { from: 'HAND', id: null },
      handSet: [],
    });
    const r34 = recordOf(rows, 'Syria/R-34');
    assert.deepEqual(
      [r34['floor'], r34['ceiling'], r34['usingPositionId']],
      [{ value: 3000, unit: 'MSL' }, { value: 280, unit: 'FL' }, null],
    );
    assert.equal(recordOf(rows, 'Syria/MOAE')['usingPositionId'], 'GCI');
    assert.deepEqual(recordOf(rows, 'Syria/VR-101')['legs'], [
      {
        fix: { name: 'A', lat: 34, lon: 37 },
        floor: { value: 500, unit: 'MSL' },
        ceiling: { value: 120, unit: 'FL' },
        widthNm: 4,
      },
      { fix: { name: 'B', lat: 34.5, lon: 37.5 }, floor: null, ceiling: null, widthNm: null },
    ]);
  }));

test('excludes follow the new codes, in the shipped areas too, and lose an area that is left out', () =>
  withSot(async ({ load, stored }) => {
    const { code, stderr } = await load({ ...CODES, 'Syria/LTAG-CZ': 'TOWER', 'Syria/LTAG-RAPCON': 'RAPCON' });
    assert.equal(code, 0, stderr);
    const rows = await stored();
    assert.deepEqual(recordOf(rows, 'Syria/RAPCON')['excludes'], ['TOWER']);
    assert.deepEqual(recordOf(rows, 'Syria/ANKARA-FIR')['excludes'], ['TOWER', 'RAPCON']);
  }));

test('a shipped area that was deleted on the Board does not come back', () =>
  withSot(async ({ board, list, load, stored }) => {
    const path = board((file) => {
      file.airspaces.byTheater['Syria'] = areasOf(file).filter((a) => a.airspaceId !== 'LTAG-RAPCON');
    });
    const listed = await list(path);
    assert.match(listed.stderr, /^Syria\/LTAG-RAPCON: deleted on the Board, left out$/m);
    assert.match(listed.stderr, /^Syria\/SYRIA-CENTER: excludes LTAG-RAPCON, which is left out$/m);
    const codes = JSON.parse(listed.stdout) as Obj;
    assert.ok(!('Syria/LTAG-RAPCON' in codes));
    const { code, stderr } = await load(codes, { board: path });
    assert.equal(code, 0, stderr);
    const rows = await stored();
    assert.ok(!rows.some((r) => r.key === 'Syria/ADANA-MTMA'));
    assert.deepEqual(recordOf(rows, 'Syria/ANKARA-FIR')['excludes'], ['INCIRLIK-CTR']);
  }));

test('whatever is not settled stops the import before anything is sent, all of it named at once', () =>
  withSot(async ({ board, load, stored }) => {
    const missing = without(CODES, 'Syria/MOAE');
    const codes = { ...missing, 'Syria/34': '?', 'Syria/VR101': 'R-21', 'Syria/CVN-72-CCA': 'CCA', 'Syria/OLD': 'OLD' };
    const bad = await load(codes);
    assert.equal(bad.code, 2);
    for (const line of [
      'Syria/MOAE: not in the codes file',
      'Syria/34: has no code yet',
      'Syria/R21, Syria/VR101: the same code R-21',
      'Syria/CVN-72-CCA: moves with CVN-72: only null fits',
      'Syria/OLD: no such area',
    ]) {
      assert.ok(bad.stderr.includes(`${line}\n`), `${line}\n---\n${bad.stderr}`);
    }
    const path = board((file) => {
      definitionOf(file, '34')['altUpperFt'] = 12345;
      definitionOf(file, 'MOAE')['type'] = null;
      definitionOf(file, 'VR101')['name'] = 'range 21';
    });
    const values = await load(CODES, { board: path });
    assert.equal(values.code, 2);
    assert.match(values.stderr, /^Syria\/34: ceiling 12345 ft is no whole flight level$/m);
    assert.match(values.stderr, /^Syria\/MOAE: type must be one of /m);
    assert.match(values.stderr, /^Syria\/R21, Syria\/VR101: the same name range 21$/m);
    assert.deepEqual(await stored(), []);
  }));

test('a theater the SOT does not know stops it too', () =>
  withSot(async ({ board, load }) => {
    const path = board((file) => {
      file.airspaces.byTheater['Mars'] = [
        { airspaceId: 'MOAM', definition: { ...definitionOf(file, 'MOAE'), airspaceId: 'MOAM' } },
      ];
    });
    const { code, stderr } = await load({ ...CODES, 'Mars/MOAM': 'MOAM' }, { board: path });
    assert.equal(code, 2);
    assert.match(stderr, /^Mars\/MOAM: theater Mars is not in the SOT$/m);
  }));

test('a filled item refuses; --resume finishes a stopped run, but not over a record that differs', () =>
  withSot(async ({ load, stored, send }) => {
    assert.equal((await load(CODES)).code, 0);
    const before = await stored();
    const again = await load(CODES);
    assert.equal(again.code, 2);
    assert.match(again.stderr, /already holds records \(7\)/);

    assert.equal(await send('airspaces', { op: 'delete', key: 'Syria/MOAE' }), 200);
    const resumed = await load(CODES, { resume: true });
    assert.equal(resumed.code, 0, resumed.stderr);
    assert.deepEqual(await stored(), before);

    const moae = without(recordOf(before, 'Syria/MOAE'), 'origin', 'handSet');
    assert.equal(await send('airspaces', { op: 'put', key: 'Syria/MOAE', record: { ...moae, name: 'Renamed' } }), 200);
    const differs = await load(CODES, { resume: true });
    assert.equal(differs.code, 2);
    assert.match(differs.stderr, /Syria\/MOAE: stored, but not as the files give it/);
  }));

test('a wrong command line prints the usage', () =>
  withSot(async ({ list }) => {
    const { code, stderr } = await list('--codes');
    assert.equal(code, 2);
    assert.match(stderr, /usage: /);
  }));
