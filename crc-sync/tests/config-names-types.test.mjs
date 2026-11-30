import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// crc-sync's shipped config names DCS unit types; their display names are crc-sync's own config too
// (config/aircraft-types.json and config/naval-types.json, docs/wip/DES-SSOT-P05.md §5.4). A type named here that those
// tables do not know would have no label in crc-desktop.
const CONFIG_DIR = path.join(import.meta.dirname, '../config');
const config = (f) => JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, f), 'utf8'));

test('every radar and carrierRadar type of sensor-specs is a known aircraft or naval type', () => {
  const aircraft = config('aircraft-types.json').types;
  const naval = config('naval-types.json').types;
  const specs = config('sensor-specs.json');
  const named = [...Object.keys(specs.radar), ...Object.keys(specs.carrierRadar)];
  assert.ok(named.length > 0);
  const unknown = named.filter((t) => !Object.hasOwn(aircraft, t) && !Object.hasOwn(naval, t));
  assert.deepEqual(unknown, []);
});

test('every efsp-carriers hull matched by type names a known naval type', () => {
  const naval = config('naval-types.json').types;
  const typed = config('efsp-carriers.json').hulls.filter((h) => h.match && h.match.type !== undefined);
  assert.ok(typed.length > 0);
  const unknown = typed.filter((h) => !Object.hasOwn(naval, h.match.type)).map((h) => `${h.hullId}: ${h.match.type}`);
  assert.deepEqual(unknown, []);
});
