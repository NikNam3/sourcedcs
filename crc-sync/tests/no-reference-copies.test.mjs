// SSOT phase 0+1 (docs/wip/DES-SSOT.md): the reference tables live once, in
// refdata/. This pins that the copies each app used to carry stay deleted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const REMOVED_PATHS = [
  'crc-sync/data/icao.json',
  'crc-sync/config/theaters.json',
  'crc-desktop/app/data',
  'atobrief/data/sam_database.json',
  'data/weaponsdata.json',
  'docs/atobrief/default_freq',
];

// Literals that only appeared in the deleted tables. `'65D':` stands for the
// old atobrief weapon table (atobrief still has a WEAPON_DB variable, built
// from refdata/weapons/short-codes.json).
const TABLE_MARKERS = [
  'AIRDROME_IDS',
  '_THEATRE_OFFSET',
  'CVN_NAMES',
  "'65D':",
  '_WEAPON_CAT: dict',
  '"OSLK"',
  '"LTAG": {',
];

// refdata/ is where the data belongs; docs describe history; tests and their
// fixtures pass stub tables (and this file names every marker).
const EXCLUDED = /^(refdata|docs)\/|(^|\/)(tests?|e2e|fixtures)\//;

test('the deleted reference copies do not exist', () => {
  const present = REMOVED_PATHS.filter((p) => existsSync(path.join(ROOT, p)));
  assert.deepEqual(present, []);
});

test('no tracked source file outside refdata/ carries a reference table', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--', '*.py', '*.js', '*.mjs'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter((f) => f && !EXCLUDED.test(f) && existsSync(path.join(ROOT, f)));
  assert.ok(files.length > 100, `expected the repo's source files, got ${files.length}`);
  const hits = [];
  for (const f of files) {
    const text = readFileSync(path.join(ROOT, f), 'utf8');
    for (const marker of TABLE_MARKERS) if (text.includes(marker)) hits.push(`${f}: ${marker}`);
  }
  assert.deepEqual(hits, []);
});
