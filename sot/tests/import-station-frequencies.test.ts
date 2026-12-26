// tools/import-station-frequencies.ts against the app on PGlite: it puts a file's station frequencies the SOT has not, keeps
// every one it has, and sends nothing without --go.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { withToolSot, type ToolSot } from './helpers/tool-sot.ts';

const TOOL = fileURLToPath(new URL('../tools/import-station-frequencies.ts', import.meta.url));
const SHIPPED = fileURLToPath(new URL('../tools/frequencies-ankara.json', import.meta.url));
const LIMIT = { timeout: 120_000 };
const FILE = { source: 'AIP', local: [], records: { 'XXXX/A1': 118.1, 'XXXX/A2': 118.2 } };

const mhzOf = async (sot: ToolSot) =>
  Object.fromEntries((await sot.stored('frequencies', 'all')).map(({ key, record }) => [key, record['mhz']]));

test('without --go it lists what it would put and sends nothing', LIMIT, () =>
  withToolSot(async (sot) => {
    const result = await sot.tool(TOOL, [sot.write(FILE)]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(
      result.stdout,
      /^put {2}XXXX\/A1 118\.1\nput {2}XXXX\/A2 118\.2\n2 to put, 0 stored already\nnothing sent/,
    );
    assert.deepEqual(await mhzOf(sot), {});
  }),
);

test('a frequency a controller changed is kept and named; a second run puts nothing', LIMIT, () =>
  withToolSot(async (sot) => {
    assert.equal((await sot.tool(TOOL, [sot.write({ ...FILE, records: { 'XXXX/A1': 119 } }), '--go'])).code, 0);
    const result = await sot.tool(TOOL, [sot.write(FILE), '--go']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /kept {2}XXXX\/A1 119 \(the file has 118\.1\)/);
    assert.deepEqual(await mhzOf(sot), { 'XXXX/A1': 119, 'XXXX/A2': 118.2 });
    assert.match((await sot.tool(TOOL, [sot.write(FILE), '--go'])).stdout, /0 to put, 2 stored already/);
  }),
);

test('a file with a value that is no number, or no file, sends nothing', LIMIT, () =>
  withToolSot(async (sot) => {
    const bad = await sot.tool(TOOL, [sot.write({ records: { 'XXXX/A1': 118.1, 'XXXX/A2': '118.2' } }), '--go']);
    assert.equal(bad.code, 2);
    assert.match(bad.stderr, /XXXX\/A2/);
    assert.equal((await sot.tool(TOOL, ['--go'])).code, 2);
    assert.deepEqual(await mhzOf(sot), {});
  }),
);

test(
  "Ankara's file: 48 Positions, 48 different VHF values with LTAA15L's own, and the SOT takes every one",
  LIMIT,
  () =>
    withToolSot(async (sot) => {
      const { records } = JSON.parse(readFileSync(SHIPPED, 'utf8')) as { records: Record<string, number> };
      const vhf = Object.entries(records).filter(([key]) => !key.endsWith('-UHF'));
      assert.equal(new Set([...vhf.map(([, mhz]) => mhz), 119.425]).size, 48);
      const result = await sot.tool(TOOL, [SHIPPED, '--go']);
      assert.equal(result.code, 0, result.stderr);
      assert.deepEqual(await mhzOf(sot), records);
    }),
);
