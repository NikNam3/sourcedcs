import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// crc-sync's shipped config names DCS unit types; the names themselves are refdata's (docs/wip/DES-SSOT.md). A type
// here that refdata does not know would have no label in crc-desktop and no entry in the shared table.
const { readRefdata } = await import('../src/refdata.js');

const CONFIG_DIR = path.join(import.meta.dirname, '../config');
const config = (f) => JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, f), 'utf8'));

test('every radar and carrierRadar type of sensor-specs is a refdata aircraft or carrier type', () => {
  const aircraft = readRefdata('aircraft-types.json', {}).types;
  const carriers = readRefdata('carrier-types.json', {}).types;
  const specs = config('sensor-specs.json');
  const named = [...Object.keys(specs.radar), ...Object.keys(specs.carrierRadar)];
  assert.ok(named.length > 0);
  const unknown = named.filter((t) => !Object.hasOwn(aircraft, t) && !Object.hasOwn(carriers, t));
  assert.deepEqual(unknown, []);
});

test('every efsp-carriers hull matched by type names a refdata carrier type', () => {
  const carriers = readRefdata('carrier-types.json', {}).types;
  const typed = config('efsp-carriers.json').hulls.filter((h) => h.match && h.match.type !== undefined);
  assert.ok(typed.length > 0);
  const unknown = typed.filter((h) => !Object.hasOwn(carriers, h.match.type)).map((h) => `${h.hullId}: ${h.match.type}`);
  assert.deepEqual(unknown, []);
});
