'use strict';

// The kept stores' registry and their file, state/efsp-stores.json (STATE-MODEL-PLAN-S2 Task 14, P3): the beacon
// code allocator (Q35: the codes held and those released in the last hour). Every flight-side store is the flight store's (src/flight-runtime/store/);
// the Board's are gone (docs/wip/state-model-s2/cut-list.md).
//
//   { v: 1, persistedWallAt, codes: { allocated: [[code, holder]], recentlyReleased } }
//
// A registry entry: `key` (the key in the file), `build(deps)`, `snapshot(store)`, `restore(store, data)`.
// Strict read (ADR 0095): bad JSON, an unknown key or a newer
// `v` stops start-up naming the file; a missing file is a first run. Written atomically, only when the body changed.

const fs = require('fs');
const { anyOf, arrayOf, checkShape } = require('../persisted-shape');
const { ensureDirFor } = require('../state-paths');

const VERSION = 1;

const REGISTRY = [
  {
    key: 'codes',
    build: ({ codeAllocator }) => codeAllocator,
    snapshot: (a) => ({ allocated: a.snapshot(), recentlyReleased: a.recentlyReleased }),
    restore: (a, data) => { a.restore(data.allocated); a.restoreRecentlyReleased(data.recentlyReleased); },
  },
];

const SHAPE = {
  v: true, persistedWallAt: true,
  codes: { allocated: true, recentlyReleased: arrayOf(anyOf('code', 'at')) },
};

class StoresFileError extends Error {
  constructor(file, reason) {
    super(`[efsp] ${file}: ${reason}`);
    this.name = 'StoresFileError';
    this.file = file;
    this.reason = reason;
  }
}

/** The parsed and shape-checked file, or null when there is none (a first run). Throws StoresFileError. */
function readStoresFile(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new StoresFileError(file, `cannot read: ${e.message}`);
  }
  let data;
  try { data = JSON.parse(raw); } catch (e) { throw new StoresFileError(file, `not valid JSON: ${e.message}`); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new StoresFileError(file, 'not an object');
  if (data.v !== VERSION) throw new StoresFileError(file, `version ${JSON.stringify(data.v)}, this build reads ${VERSION}`);
  for (const entry of REGISTRY) if (!data[entry.key]) throw new StoresFileError(file, `${entry.key} is missing`);
  checkShape(data, SHAPE, {
    arrayWhereObject: (at) => new StoresFileError(file, `holds an array at "${at}", which this build keeps as an object`),
    unknownKey: (at) => new StoresFileError(file, `unknown key "${at}"`),
  });
  return data;
}

/** Restores every store from `data` (readStoresFile's); a store that refuses its part stops start-up naming the file. */
function restoreStores(stores, data, file) {
  if (!data) return;
  for (const entry of REGISTRY) {
    try { entry.restore(stores[entry.key], data[entry.key]); } catch (e) { throw new StoresFileError(file, `${entry.key}: ${e.message}`); }
  }
}

/** The file's body but `v` and `persistedWallAt`, as JSON text (what "unchanged" compares). */
function bodyOf(stores) {
  return JSON.stringify(Object.fromEntries(REGISTRY.map(e => [e.key, e.snapshot(stores[e.key])])));
}

/** Writes `body` (bodyOf's) to `file` through a sibling and a rename (atomic on POSIX). */
function writeStoresFile(file, body, wallAt) {
  ensureDirFor(file);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `{"v":${VERSION},"persistedWallAt":${JSON.stringify(wallAt)},${body.slice(1)}\n`);
  fs.renameSync(tmp, file);
}

module.exports = { VERSION, REGISTRY, SHAPE, StoresFileError, readStoresFile, restoreStores, bodyOf, writeStoresFile };
