// tools/rename-sectors.ts against the app on PGlite: the stored areas and frequencies of Ankara's sectors get the new
// Position ids with their stored values, nobody else's change, and --back undoes it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { withToolSot, type Obj, type ToolSot } from './helpers/tool-sot.ts';

const TOOL = fileURLToPath(new URL('../tools/rename-sectors.ts', import.meta.url));
const LIMIT = { timeout: 120_000 };

const area = (airspaceId: string, owner: string, west: number): Obj => ({
  airspaceId,
  theater: 'Syria',
  kind: 'JURISDICTION',
  name: airspaceId,
  controllingPositionId: owner,
  ownerPositionIds: [owner],
  airspaceClass: 'C',
  vfrService: null,
  floor: null,
  ceiling: null,
  geometry: {
    source: 'POLYGON',
    points: [
      [30, west],
      [35, west],
      [35, west + 2],
      [30, west + 2],
    ],
  },
  excludes: [],
  sourceText: null,
});
const FREQUENCIES = { 'LTAA/15U': 125.95, 'LTAA/1L-UHF': 264.7, 'LTAA/CTR': 380.25, 'LCCC/CTR': 126.3 };

async function fill(sot: ToolSot): Promise<void> {
  for (const record of [area('LTAA-15U-C', 'LTAA15U', 30), area('LCCC-C', 'NIC', 34)])
    assert.equal(await sot.send('airspaces', { op: 'put', key: `Syria/${String(record['airspaceId'])}`, record }), 200);
  for (const [key, mhz] of Object.entries(FREQUENCIES))
    assert.equal(await sot.send('frequencies', { op: 'put', key, record: { mhz } }), 200);
}

const frequencies = async (sot: ToolSot): Promise<Obj> =>
  Object.fromEntries((await sot.stored('frequencies')).map(({ key, record }) => [key, record['mhz']]));
const owners = async (sot: ToolSot): Promise<unknown[]> =>
  (await sot.stored()).map(({ record: r }) => [r['airspaceId'], r['controllingPositionId'], r['ownerPositionIds']]);

test('it renames what is stored, a second run finds nothing, and --back undoes it', LIMIT, () =>
  withToolSot(async (sot) => {
    await fill(sot);
    const [areasBefore, frequenciesBefore] = [await owners(sot), await frequencies(sot)];
    const dry = await sot.tool(TOOL, []);
    assert.equal(dry.code, 0, dry.stderr);
    assert.match(
      dry.stdout,
      /area Syria\/LTAA-15U-C\n[^]*LTAA\/S15U -> LTAA\/15U 125\.95[^]*1 areas, 4 changes[^]*nothing sent/,
    );
    assert.deepEqual([await owners(sot), await frequencies(sot)], [areasBefore, frequenciesBefore]);

    const sent = await sot.tool(TOOL, ['--go']);
    assert.equal(sent.code, 0, sent.stderr);
    assert.deepEqual(await owners(sot), [
      ['LCCC-C', 'NIC', ['NIC']],
      ['LTAA-15U-C', 'LTAA15U', ['LTAA15U']],
    ]);
    assert.deepEqual(await frequencies(sot), {
      'LTAA/15U': 125.95,
      'LTAA/1L-UHF': 264.7,
      'LTAA/CTR': 380.25,
      'LCCC/CTR': 126.3,
    });
    assert.match((await sot.tool(TOOL, ['--go'])).stdout, /0 areas, 0 changes/);

    assert.equal((await sot.tool(TOOL, ['--go', '--back'])).code, 0);
    assert.deepEqual([await owners(sot), await frequencies(sot)], [areasBefore, frequenciesBefore]);
  }),
);

test(
  'a new key stored with another frequency stops it before anything is sent; with the same one the old key goes',
  LIMIT,
  () =>
    withToolSot(async (sot) => {
      await fill(sot);
      await sot.send('frequencies', { op: 'put', key: 'LTAA/15U', record: { mhz: 131.35 } });
      const before = [await owners(sot), await frequencies(sot)];
      const stopped = await sot.tool(TOOL, ['--go']);
      assert.equal(stopped.code, 2);
      assert.match(stopped.stderr, /LTAA\/15U: stored already as 131\.35/);
      assert.deepEqual([await owners(sot), await frequencies(sot)], before);

      await sot.send('frequencies', { op: 'put', key: 'LTAA/15U', record: { mhz: 125.95 } });
      assert.equal((await sot.tool(TOOL, ['--go'])).code, 0);
      assert.equal('LTAA/15U' in (await frequencies(sot)), false);
      assert.equal((await sot.tool(TOOL, ['--now'])).code, 2);
    }),
);
