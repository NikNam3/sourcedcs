import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// docs/adr/0167, docs/wip/DES-SSOT.md: the scenario time, the theater and the mission start come from the SOT only.
// No file under src/ asks its own DCS link for them. tools/terrain/ (human-run) may, and is not under src/.

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src');
const FORBIDDEN = ['GetScenarioCurrentTime', 'GetTheatre', "'mission-start'"];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
}

test('no file under src/ reads scenario time, theater or mission_start from DCS', () => {
  const found = [];
  for (const file of walk(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const word of FORBIDDEN) if (text.includes(word)) found.push(`${path.relative(SRC, file)}: ${word}`);
  }
  assert.deepEqual(found, []);
});
