// DES-ROLES §4.4, §7 (docs/wip/ROLES-PLAN-S3.md): no code, server or client, falls back to a Facility a message or call
// did not name. A scan of crc-sync/src and crc-desktop/app/public/js for the default's names, comments included.
// PENDING holds the files the slice's later tasks clear (path -> count): a count may only fall, and a file that is
// clean must leave the list, so the list only shrinks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.join(import.meta.dirname, '../..');
const ROOTS = ['crc-sync/src', 'crc-desktop/app/public/js'];
const PATTERN = /DEFAULT_FACILITY_ID|defaultFacilityId/;
// path (relative to the repo root) -> hits
const PENDING = {
  'crc-sync/src/efsp/efsp-ws.js': 4,
  'crc-sync/src/efsp/metrics.js': 2,
  'crc-sync/src/efsp/wire/families/marsa.js': 1,
  'crc-sync/src/efsp/wire/families/runway-status.js': 1,
  'crc-desktop/app/public/js/panels/metrics-panel.js': 3,
  'crc-desktop/app/public/js/panels/efsp/facility-topology.js': 2,
  'crc-desktop/app/public/js/panels/efsp/efsp-ws.js': 2,
};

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

test('no default Facility in crc-sync/src or crc-desktop/app/public/js outside the pending list (DES-ROLES §4.4)', () => {
  const problems = [];
  for (const [rel, hits] of scan()) {
    const allowed = PENDING[rel] ?? 0;
    if (hits.length > allowed) problems.push(...hits);
  }
  assert.deepEqual(problems, [], `a default Facility:\n${problems.join('\n')}`);
});

test('the pending list only shrinks: a listed file still has exactly its count', () => {
  const byFile = scan();
  const stale = [];
  for (const [rel, count] of Object.entries(PENDING)) {
    const n = (byFile.get(rel) || []).length;
    if (n !== count) stale.push(`${rel}: listed ${count}, found ${n}`);
  }
  assert.deepEqual(stale, [], 'update PENDING (lower the count or remove the file)');
});
