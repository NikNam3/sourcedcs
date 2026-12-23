// tools/import-outlines.ts against the app on PGlite (DES-OPENAIP §4): without --go it checks and sends nothing; with
// --go it deletes the area it replaces and puts the file's areas through the domain's own rules; anything the SOT would
// refuse stops it before the first change.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { withToolSot, type Obj, type ToolSot } from './helpers/tool-sot.ts';

const TOOL = fileURLToPath(new URL('../tools/import-outlines.ts', import.meta.url));

const box = (south: number, west: number, north: number, east: number) => ({
  source: 'POLYGON',
  points: [
    [south, west],
    [north, west],
    [north, east],
    [south, east],
  ],
});

function area(airspaceId: string, fields: Obj): Obj {
  return {
    airspaceId,
    theater: 'Syria',
    kind: 'JURISDICTION',
    name: `${airspaceId} name`,
    controllingPositionId: 'CTR',
    ownerPositionIds: ['CTR'],
    airspaceClass: 'C',
    vfrService: null,
    floor: null,
    ceiling: null,
    geometry: box(30, 30, 40, 40),
    excludes: [],
    sourceText: null,
    ...fields,
  };
}

const TOWER = area('TWR-CZ', {
  controllingPositionId: 'LC',
  ownerPositionIds: ['LC'],
  airspaceClass: 'D',
  ceiling: { value: 3000, unit: 'MSL' },
  geometry: { source: 'CIRCLE', centre: { lat: 35, lon: 33 }, radiusNm: 5, cut: null },
});
const OLD_CENTER = area('OLD-CENTER', { airspaceClass: null, vfrService: 'ADVISORY', excludes: ['TWR-CZ'] });
const WEST_E = area('WEST-E', {
  airspaceClass: 'E',
  ceiling: { value: 305, unit: 'FL' },
  geometry: box(30, 30, 40, 35),
  excludes: ['TWR-CZ'],
});
const WEST_C = area('WEST-C', {
  floor: { value: 305, unit: 'FL' },
  ceiling: { value: 660, unit: 'FL' },
  geometry: box(30, 30, 40, 35),
});
const EAST_C = area('EAST-C', {
  ownerPositionIds: ['NIC'],
  controllingPositionId: 'NIC',
  geometry: box(30, 35, 40, 40),
});
const FILE = { theater: 'Syria', areas: [WEST_C, WEST_E, EAST_C].map((record) => ({ record, faults: [] })) };

async function seeded(sot: ToolSot): Promise<void> {
  for (const record of [TOWER, OLD_CENTER]) {
    assert.equal(await sot.send('airspaces', { op: 'put', key: `Syria/${String(record['airspaceId'])}`, record }), 200);
  }
}

const codes = async (sot: ToolSot) => (await sot.stored()).map((row) => row.key).sort();

const run = (sot: ToolSot, file: unknown, ...flags: string[]) => sot.tool(TOOL, ['--file', sot.write(file), ...flags]);

test('without --go it lists what it would do and sends nothing', () =>
  withToolSot(async (sot) => {
    await seeded(sot);
    const result = await run(sot, FILE, '--replace', 'OLD-CENTER');
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n'), [
      'delete Syria/OLD-CENTER',
      'put    Syria/WEST-C',
      'put    Syria/WEST-E',
      'put    Syria/EAST-C',
      'nothing sent (--go sends it)',
    ]);
    assert.deepEqual(await codes(sot), ['Syria/OLD-CENTER', 'Syria/TWR-CZ']);
  }));

test('--go replaces the old Center with the file, as hand records', () =>
  withToolSot(async (sot) => {
    await seeded(sot);
    const result = await run(sot, FILE, '--replace', 'OLD-CENTER', '--go');
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /airspaces\.all 3 put, 1 deleted/);
    assert.deepEqual(await codes(sot), ['Syria/EAST-C', 'Syria/TWR-CZ', 'Syria/WEST-C', 'Syria/WEST-E']);
    const west = (await sot.stored()).find((row) => row.key === 'Syria/WEST-E')?.record;
    assert.deepEqual(west, { ...WEST_E, origin: { from: 'HAND', id: null }, handSet: [] });
  }));

test('whatever the SOT would refuse stops it before anything is sent, all of it named', () =>
  withToolSot(async (sot) => {
    await seeded(sot);
    const overlap = await run(sot, FILE, '--go');
    assert.equal(overlap.code, 2);
    assert.match(overlap.stderr, /would share volume/);
    const broken = {
      theater: 'Syria',
      areas: [{ record: { ...WEST_E, excludes: ['NOWHERE'] } }, { record: { ...EAST_C, airspaceClass: null } }],
    };
    const refused = await run(sot, broken, '--replace', 'OLD-CENTER', '--go');
    assert.equal(refused.code, 2);
    assert.match(refused.stderr, /Syria\/EAST-C: vfrService is needed/);
    const noArea = await run(
      sot,
      { theater: 'Syria', areas: [{ record: { ...WEST_E, excludes: ['NOWHERE'] } }] },
      '--replace',
      'OLD-CENTER',
      '--go',
    );
    assert.equal(noArea.code, 2);
    assert.match(noArea.stderr, /Syria\/WEST-E: excludes NOWHERE, which is no area/);
    const missing = await run(sot, FILE, '--replace', 'GONE', '--go');
    assert.match(missing.stderr, /Syria\/GONE: to replace, but not stored/);
    assert.deepEqual(await codes(sot), ['Syria/OLD-CENTER', 'Syria/TWR-CZ']);
  }));

test('a stored code refuses; --resume finishes a stopped run, but not over a record that differs', () =>
  withToolSot(async (sot) => {
    await seeded(sot);
    assert.equal((await run(sot, FILE, '--replace', 'OLD-CENTER', '--go')).code, 0);
    const again = await run(sot, FILE, '--go');
    assert.equal(again.code, 2);
    assert.match(again.stderr, /Syria\/WEST-C: stored already/);

    assert.equal(await sot.send('airspaces', { op: 'delete', key: 'Syria/EAST-C' }), 200);
    const resumed = await run(sot, FILE, '--replace', 'OLD-CENTER', '--go', '--resume');
    assert.equal(resumed.code, 0, resumed.stderr);
    assert.match(resumed.stdout, /put {4}Syria\/EAST-C\nkept {3}2 stored already/);
    assert.deepEqual(await codes(sot), ['Syria/EAST-C', 'Syria/TWR-CZ', 'Syria/WEST-C', 'Syria/WEST-E']);

    const renamed = { ...WEST_C, name: 'Renamed' };
    assert.equal(await sot.send('airspaces', { op: 'put', key: 'Syria/WEST-C', record: renamed }), 200);
    const differs = await run(sot, FILE, '--go', '--resume');
    assert.equal(differs.code, 2);
    assert.match(differs.stderr, /Syria\/WEST-C: stored, but not as the file gives it/);
  }));

test('--replace of a code in the file puts its new version, and again changes nothing', () =>
  withToolSot(async (sot) => {
    await seeded(sot);
    assert.equal((await run(sot, FILE, '--replace', 'OLD-CENTER', '--go')).code, 0);
    // WEST-C grows into the place EAST-C leaves, so neither fits beside the other's old outline
    const file = {
      theater: 'Syria',
      areas: [{ ...WEST_C, geometry: box(30, 30, 45, 37) }, WEST_E, { ...EAST_C, geometry: box(30, 37, 45, 45) }].map(
        (record) => ({ record }),
      ),
    };
    const flags = ['WEST-C', 'WEST-E', 'EAST-C'].flatMap((code) => ['--replace', code]);
    const replaced = await run(sot, file, ...flags, '--go');
    assert.equal(replaced.code, 0, replaced.stderr);
    assert.match(replaced.stdout, /kept {3}1 stored already[^]*2 put, 2 deleted/);
    const east = (await sot.stored()).find((row) => row.key === 'Syria/EAST-C')?.record;
    assert.deepEqual(east?.['geometry'], box(30, 37, 45, 45));
    const again = await run(sot, file, ...flags, '--go');
    assert.equal(again.code, 0, again.stderr);
    assert.match(again.stdout, /0 put, 0 deleted/);
  }));

test('a wrong command line prints the usage', () =>
  withToolSot(async (sot) => {
    for (const args of [[], ['--file'], ['--file', 'x.json', '--resume'], ['--file', 'x.json', '--now']]) {
      const { code, stderr } = await sot.tool(TOOL, args);
      assert.equal(code, 2, args.join(' '));
      assert.match(stderr, /usage: /);
    }
  }));
