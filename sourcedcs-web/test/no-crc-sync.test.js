'use strict';
/* The website reads and changes airspaces in the SOT, never through crc-sync (docs/adr/0182). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SKIP = new Set(['node_modules', 'test', 'data']);
const GONE = ['crcsync-client', 'SOURCEDCS_CRCSYNC_URL', 'AIRSPACE_SERVICE_TOKEN', 'airspace-registry',
  // The SOT is the hub: the weather service is reached through it (docs/adr/0192).
  'WEATHER_URL', 'http://weather'];

function* files(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (/\.(js|mjs|html)$/.test(entry.name)) yield full;
  }
}

test('no file of the website calls crc-sync', () => {
  const found = [];
  for (const file of files(ROOT)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const word of GONE) if (text.includes(word)) found.push(path.relative(ROOT, file) + ': ' + word);
  }
  assert.deepEqual(found, []);
});
