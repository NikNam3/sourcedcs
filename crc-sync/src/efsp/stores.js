'use strict';

// The kept stores' registry and their file, state/efsp-stores.json (STATE-MODEL-PLAN-S2 Task 14, P3): the airspace
// registry (docs/adr/0098: its definitions, their edits and their state) and the beacon code allocator (Q35: the codes
// held and those released in the last hour). Every flight-side store is the flight store's (src/flight-runtime/store/);
// the Board's are gone (docs/wip/state-model-s2/cut-list.md).
//
//   { v: 1, persistedWallAt, airspaces: { byTheater, seeded }, codes: { allocated: [[code, holder]], recentlyReleased } }
//
// A registry entry: `key` (the key in the file), `build(deps)`, `snapshot(store)`, `restore(store, data)`, and `sync` for a
// store a client follows by seq and epoch (docs/adr/0106). Strict read (ADR 0095): bad JSON, an unknown key or a newer
// `v` stops start-up naming the file; a missing file is a first run. Written atomically, only when the body changed.

const fs = require('fs');
const { AirspaceStore } = require('./airspace-store');
const { fallbackOwners } = require('./airspace/fallback-facility');
const { rowFor } = require('./authority/airspace');
const { anyOf, arrayOf, mapOf, checkShape } = require('../persisted-shape');
const { ensureDirFor } = require('../state-paths');

const VERSION = 1;

const REGISTRY = [
  {
    key: 'airspaces',
    sync: { key: 'airspaces', seqKey: 'airspaceSeq', epochKey: 'airspaceEpoch', deltaType: 'efsp-airspace-delta', gapFromDeltas: true },
    // Nothing reads flights here any more: an area's occupants, a ROUTE's occupancy and a transit's flight were the Board's
    // (docs/adr/0124, 0128), and come back on flight records in stage 4 (1A). A carrier circle follows no hull (H204).
    build: ({ clock, currentTheater, facility, mutationLog, fallbackFacilityId }) => new AirspaceStore({
      clock, mutationLog, currentTheater,
      occupantsFor: () => [], routeOccupancyFor: () => 0, transitFlight: () => null, hullPosition: () => null,
      fallbackFacilityId, fallbackOwners: () => fallbackOwners(fallbackFacilityId, facility),
      facilityLookup: {
        hasFacility: (id) => facility.getFacilityIds().includes(id),
        positionsOf: (id) => (facility.getFacilityIds().includes(id) ? facility.getPositionSet(id) : []),
        facilityOfPosition: (positionId) => facility.facilityOf(positionId),
        hasHull: () => false,
      },
      authority: {
        rowOf: (positionId) => rowFor(positionId, { role: facility.roleOf(positionId), classOf: facility.getPositionClass }),
        classOf: facility.getPositionClass,
        editsCarrierState: () => false,
      },
    }),
    snapshot: (s) => s.snapshot(),
    restore: (s, data) => s.restore(data),
  },
  {
    key: 'codes',
    build: ({ codeAllocator }) => codeAllocator,
    snapshot: (a) => ({ allocated: a.snapshot(), recentlyReleased: a.recentlyReleased }),
    restore: (a, data) => { a.restore(data.allocated); a.restoreRecentlyReleased(data.recentlyReleased); },
  },
];

const SHAPE = {
  v: true, persistedWallAt: true,
  airspaces: {
    byTheater: mapOf(arrayOf({
      ...anyOf('airspaceId', 'theater', 'definition', 'defRev', 'definitionHistory', 'lastDenial', 'pendingRequest',
        'rev', 'state', 'transitions', 'updatedAt', 'updatedBy', 'window'),
      transits: arrayOf(anyOf('callsign', 'completedAt', 'completedBy', 'completedPositionId', 'decidedAt', 'decidedBy',
        'decidedPositionId', 'flightDataId', 'note', 'reason', 'requestedAt', 'requestedBy', 'requestedPositionId', 'selfCoordinated', 'state')),
    })),
    seeded: mapOf(true),
  },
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

// The stores a client follows by seq and epoch (docs/adr/0106), with the registry key to find the instance.
const STORE_SYNC = REGISTRY.filter(e => e.sync).map(e => ({ registryKey: e.key, ...e.sync }));

module.exports = { VERSION, REGISTRY, STORE_SYNC, SHAPE, StoresFileError, readStoresFile, restoreStores, bodyOf, writeStoresFile };
