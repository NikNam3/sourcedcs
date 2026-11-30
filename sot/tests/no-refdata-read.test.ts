// Guard (DES-SSOT-P05 §5.3, docs/adr/0170): the running SOT holds the shared reference data and never reads a
// refdata/ file. tools/import-reference.ts (outside src/) is the one reader, run by hand. A comment that names a
// refdata/ file as a source is not a read, so only quoted paths, path building and the directory variable count.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(abs);
    return /\.[cm]?[jt]s$/.test(entry.name) ? [abs] : [];
  });
}

const READS = [
  /REFDATA_DIR/,
  /\.\.\/refdata\b/,
  /['"`](\.\/)?refdata\//,
  /['"`]\/refdata['"`/]/,
  /join\([^)]*['"`]refdata['"`]/,
  /resolve\([^)]*['"`]refdata['"`]/,
  /import\([^)]*refdata/,
  /from\s+['"`][^'"`]*refdata/,
  /readReferenceRecords|import-reference|reference-records/,
];

test('sot/src reads no refdata path', () => {
  const hits: string[] = [];
  for (const file of sourceFiles(SRC)) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (READS.some((re) => re.test(line))) hits.push(`${relative(ROOT, file)}:${String(i + 1)}: ${line.trim()}`);
      });
  }
  assert.deepEqual(hits, []);
});

test('the guard catches a read', () => {
  const caught = [
    "const dir = process.env['REFDATA_DIR'];",
    "readFileSync(join(root, 'refdata', 'theaters.json'));",
    "import { readReferenceRecords } from '../tools/reference-records.ts';",
    "readFileSync('/refdata/theaters.json');",
  ];
  for (const line of caught)
    assert.ok(
      READS.some((re) => re.test(line)),
      line,
    );
  assert.ok(!READS.some((re) => re.test('// from refdata/schema/theaters.schema.json')), 'a comment is not a read');
});
