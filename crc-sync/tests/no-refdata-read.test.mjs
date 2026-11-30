// docs/wip/DES-SSOT-P05.md §5.4: crc-sync reads theaters and airfields from the SOT and its own types from config/, never
// a file under refdata/. This replaces no-reference-copies.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

// The browser-facing route GET /api/refdata/v1/aircraft-types.json keeps its path (crc-desktop asks it); it is not a read.
const ROUTE = /\/api\/refdata\/v1\//g;

test('no file under src/ names refdata/ or readRefdata', () => {
  const hits = [];
  for (const f of files(SRC).filter((f) => /\.(c?js|mjs|json)$/.test(f))) {
    const text = readFileSync(f, 'utf8').replace(ROUTE, '');
    for (const needle of ['refdata/', 'readRefdata', 'REFDATA_DIR']) if (text.includes(needle)) hits.push(`${path.relative(ROOT, f)}: ${needle}`);
  }
  assert.deepEqual(hits, []);
});

test('src/refdata.js is gone; aircraft and naval types are crc-sync config', () => {
  assert.equal(existsSync(path.join(SRC, 'refdata.js')), false);
  assert.ok(existsSync(path.join(ROOT, 'config/aircraft-types.json')));
  assert.ok(existsSync(path.join(ROOT, 'config/naval-types.json')));
});
