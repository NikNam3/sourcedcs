import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* docs/wip/DES-SSOT-P04.md §5.3: crc-sync reads flight plans and airspace bookings from the SOT, never from
 * sourcedcs-web. No file under src/ names the old pull routes or the env that pointed at the web. */

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src');
const BANNED = ['/api/fpl1801', '/api/bookings', 'CRCSYNC_SOURCEDCS_WEB_URL'];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

test('no file under src/ pulls plans or bookings from sourcedcs-web', () => {
  const hits = [];
  for (const file of walk(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const word of BANNED) if (text.includes(word)) hits.push(`${path.relative(SRC, file)}: ${word}`);
  }
  assert.deepEqual(hits, []);
});
