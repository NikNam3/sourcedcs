// DES-ROLES §4.4, §7 (docs/wip/ROLES-PLAN-S3.md): no code, server or client, falls back to a Facility a message or call
// did not name. A scan of crc-sync/src and crc-desktop/app/public/js for the default's names, comments included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.join(import.meta.dirname, '../..');
const ROOTS = ['crc-sync/src', 'crc-desktop/app/public/js'];
const PATTERN = /DEFAULT_FACILITY_ID|defaultFacilityId/;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'vendor') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

function scan() {
  const byFile = new Map();
  for (const root of ROOTS) {
    for (const f of walk(path.join(REPO, root))) {
      const rel = path.relative(REPO, f).split(path.sep).join('/');
      const lines = fs.readFileSync(f, 'utf8').split('\n');
      const hits = [];
      lines.forEach((line, i) => { if (PATTERN.test(line)) hits.push(`${rel}:${i + 1}`); });
      if (hits.length) byFile.set(rel, hits);
    }
  }
  return byFile;
}

test('no default Facility in crc-sync/src or crc-desktop/app/public/js (DES-ROLES §4.4)', () => {
  const problems = [...scan().values()].flat();
  assert.deepEqual(problems, [], `a default Facility:\n${problems.join('\n')}`);
});
