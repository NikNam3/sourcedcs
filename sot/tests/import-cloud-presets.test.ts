// tools/import-cloud-presets.ts against the app on PGlite: the shipped records (made from DCS's clouds.lua) go in
// through the HTTP API and the domain's check, a second run refuses before it sends anything, and a file with a record
// the check refuses sends nothing.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { validatePreset } from '../src/domains/weather/validate.ts';
import { withToolSot } from './helpers/tool-sot.ts';

const TOOL = fileURLToPath(new URL('../tools/import-cloud-presets.ts', import.meta.url));
const SHIPPED = fileURLToPath(new URL('../tools/cloud-presets/shipped.json', import.meta.url));
const shipped = JSON.parse(readFileSync(SHIPPED, 'utf8')) as Record<string, Record<string, unknown>>;

test("the shipped file is every preset a mission maker can pick, each passing the domain's check", () => {
  const names = Object.keys(shipped);
  assert.equal(names.length, 34);
  for (let n = 1; n <= 27; n++) assert.ok(names.includes(`Preset${String(n)}`), `Preset${String(n)}`);
  for (let n = 1; n <= 6; n++) assert.ok(names.includes(`RainyPreset${String(n)}`), `RainyPreset${String(n)}`);
  assert.ok(names.includes('NEWRAINPRESET4'));
  for (const [key, record] of Object.entries(shipped)) assert.ok(validatePreset(key, record).ok, key);
});

test("the shipped presets carry DCS's allowed base, and the rain ones a visibility", () => {
  const vis = Object.fromEntries(
    Object.entries(shipped).flatMap(([k, r]) => ('visibilityM' in r ? [[k, r['visibilityM']]] : [])),
  );
  assert.deepEqual(vis, {
    NEWRAINPRESET4: 5000,
    RainyPreset1: 4000,
    RainyPreset2: 3000,
    RainyPreset3: 4000,
    RainyPreset4: 5000,
    RainyPreset5: 5000,
    RainyPreset6: 5000,
  });
  for (const [key, r] of Object.entries(shipped)) assert.ok('baseMinM' in r && 'baseMaxM' in r, key);
  assert.equal(shipped['RainyPreset1']?.['baseMinM'], 420);
});

test('importing puts every shipped preset, and a second run refuses and sends nothing', { timeout: 120_000 }, () =>
  withToolSot(async (sot) => {
    const first = await sot.tool(TOOL, []);
    assert.equal(first.stderr, '');
    assert.equal(first.code, 0);
    assert.equal(first.stdout, 'weather.cloud-presets 34\n');
    const rows = await sot.stored('weather', 'cloud-presets');
    assert.equal(rows.length, 34);
    assert.deepEqual(rows.find((row) => row.key === 'Preset9')?.record, shipped['Preset9']);

    const second = await sot.tool(TOOL, []);
    assert.equal(second.code, 2);
    assert.match(second.stderr, /weather\.cloud-presets already holds records \(34\)/);
    const resumed = await sot.tool(TOOL, ['--resume']);
    assert.equal(resumed.code, 0, resumed.stderr);
  }),
);

test('a file with a record the check refuses sends nothing', { timeout: 120_000 }, () =>
  withToolSot(async (sot) => {
    const bad = sot.write({ Preset1: shipped['Preset1'], Preset2: { layers: [], precipitation: 'NONE' } });
    const result = await sot.tool(TOOL, [bad]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /^Preset2: layers must be a list/);
    assert.equal((await sot.stored('weather', 'cloud-presets')).length, 0);
  }),
);
