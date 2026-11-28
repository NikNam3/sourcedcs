import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REFDATA_DIR, readRefdata } from './load.mjs';

test('every short code a DCS weapon name encodes to is a decodable code', () => {
  const { byDcsName, codes } = readRefdata('weapons/short-codes.json');
  for (const [name, { code }] of Object.entries(byDcsName)) {
    if (code === null) continue;
    assert.ok(Object.hasOwn(codes, code), `${name}: code ${code} is not a key of codes`);
  }
});

test('sam-systems has 9 systems with unique shortNames', () => {
  const { systems } = readRefdata('sam-systems.json');
  assert.equal(systems.length, 9);
  const names = systems.map((s) => s.shortName);
  assert.equal(new Set(names).size, names.length, `duplicate shortName in ${names.join(', ')}`);
});

test('carrier-types has none of the dead CVN_74, CVN_76, CVN_77 keys', () => {
  const { types } = readRefdata('carrier-types.json');
  for (const key of ['CVN_74', 'CVN_76', 'CVN_77']) assert.ok(!Object.hasOwn(types, key), key);
});

// One-off: Task 9 moves this into a crc-sync test and removes it here.
test('aircraft-types has exactly the radar and carrierRadar types of crc-sync sensor-specs', () => {
  const specs = JSON.parse(readFileSync(join(REFDATA_DIR, '../crc-sync/config/sensor-specs.json'), 'utf8'));
  const expected = [...Object.keys(specs.radar), ...Object.keys(specs.carrierRadar)].sort();
  assert.equal(expected.length, 51);
  const { types } = readRefdata('aircraft-types.json');
  assert.deepEqual(Object.keys(types).sort(), expected);
});
