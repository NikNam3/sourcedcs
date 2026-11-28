// Reads the reference-data files of this directory. Used by the check only; services resolve the directory
// themselves (README.md, "Where a service finds refdata").
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REFDATA_DIR = dirname(dirname(fileURLToPath(import.meta.url)));

// Top-level directories that hold no reference data.
const SKIPPED_DIRS = new Set(['schema', 'check', 'tools', 'node_modules']);

// A file under airfields/ is kind `airfields`; any other file's kind is its path without `.json`, `/` -> `-`.
// The kind names the file's schema, schema/<kind>.schema.json, whose $id is the kind.
export function kindOf(rel) {
  if (rel.startsWith('airfields/')) return 'airfields';
  return rel.replace(/\.json$/, '').replaceAll('/', '-');
}

export function readRefdata(rel) {
  const abs = join(REFDATA_DIR, rel);
  try {
    return JSON.parse(readFileSync(abs, 'utf8'));
  } catch (err) {
    throw new Error(`refdata: cannot read ${abs}: ${err.message}`);
  }
}

export function listRefdata() {
  return readdirSync(REFDATA_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => relative(REFDATA_DIR, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .filter((rel) => !SKIPPED_DIRS.has(rel.split('/')[0]))
    .filter((rel) => !/^package(-lock)?\.json$/.test(rel))
    .sort();
}
