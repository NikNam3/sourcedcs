// The local server serves crc-desktop/app/data/*.json and app.js parses aircraft-types.json with r.json():
// a malformed file silently drops the aircraft types. Pin that they parse and that only the aircraft types are left.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.join(import.meta.dirname, '../app/data');

test('every static data file the client fetches is valid JSON', () => {
  const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.json'));
  assert.deepEqual(files.sort(), ['aircraft-types.json']);
  for (const f of files) {
    assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')), `${f} is not valid JSON`);
  }
});
