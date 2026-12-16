// The old top-level `fallbackFacility` of efsp-airspaces.json is refused: outside every JURISDICTION area the airspace is
// nobody's (Class G, AIM 3-3-1), which tests/airspace-areas.test.mjs covers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const schema = require('../src/efsp/airspace-schema.js');

const SHIPPED = path.join(import.meta.dirname, '..', 'config', 'efsp-airspaces.json');

test('fallbackFacility is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'airspace-no-fallback-'));
  try {
    const file = path.join(dir, 'efsp-airspaces.json');
    for (const value of ['CENTER', null]) {
      fs.writeFileSync(file, JSON.stringify({ fallbackFacility: value, Syria: [] }));
      assert.throws(() => schema.loadStandingList({ paths: { read: file } }),
        (e) => e.message.includes(file) && /fallbackFacility/.test(e.message) && /Class G/.test(e.message));
    }
    const shipped = JSON.parse(fs.readFileSync(SHIPPED, 'utf8'));
    assert.equal('fallbackFacility' in shipped, false, 'the shipped file names none');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

