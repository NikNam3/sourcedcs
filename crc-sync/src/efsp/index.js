'use strict';

// The kept EFSP stores (STATE-MODEL-PLAN-S2 Task 14, P3): what the state model still reads of the old EFSP subsystem.
//   facility           kept-facility.js: the old getters over the kept keys of the facility files, and RANGES
//   airspaceStore      the airspace registry (docs/adr/0098), its standing list seeded once per id; its audit in mutationLog
//   codeAllocator      the beacon codes (Q35); the flight store reconciles it from the world, this file persists it
//   positionStoreFor   one PositionStore per Facility (position-stores.js): sign-on, Primary, Observer
//   serviceFrequencies the SOT's frequencies.all, followed (docs/adr/0171)
// persisted together in state/efsp-stores.json (stores.js), and their wire (kept-wire.js; the snapshot's facilityTopology,
// facility-topology.js). Every flight is the flight
// runtime's (src/flight-runtime/index.js): the Board, its monitors and its stores are gone (docs/wip/state-model-s2/cut-list.md).

const airspaceSchema = require('./airspace-schema');
const { deriveRangePositionIds } = require('./airspace-store');
const { loadFallbackFacility } = require('./airspace/fallback-facility');
const { DERIVED_FACILITY_IDS } = require('./facility-ranges');
const { CodeAllocator } = require('./code-allocator');
const { MutationLog } = require('./mutation-log');
const { createKeptFacility } = require('./kept-facility');
const { createPositionStores } = require('./position-stores');
const { createServiceFrequencies } = require('./service-frequencies');
const { ReplayCache } = require('./sync/replay-cache');
const { SERVICE_ROWS } = require('./authority/airspace');
const { REGISTRY, readStoresFile, restoreStores, bodyOf, writeStoresFile } = require('./stores');
const { reconcileAirspaceLogTail } = require('./airspace-log-tail');
const wire = require('./kept-wire');
const { signOff } = require('./positions-wire');
const { statePaths } = require('../state-paths');
const { WALL_CLOCK } = require('../mission-clock');
const log = require('../log').logger('efsp');

/**
 * @param {object} deps
 * @param {object} deps.directory the facility directory (src/facility/load.js loadFacilities)
 * @param {NodeJS.ProcessEnv} [deps.env] where the files are (CRCSYNC_EFSP_STORES_PATH, CRCSYNC_EFSP_AIRSPACES_PATH)
 * @param {{now:()=>number}} [deps.clock] the mission clock (docs/adr/0079)
 * @param {{now:()=>number}} [deps.wallClock] wall time: the code allocator's hour (V26-PLAN-1 Task 2), persistedWallAt
 * @param {() => string|null} [deps.currentTheater] the loaded mission's theater (docs/adr/0098 §2)
 * @param {(controllerId:string) => boolean} [deps.isAbsent] a closed connection still within the sign-on grace (the hub's)
 * @param {() => void} [deps.onStaffingChanged] after every sign-on or sign-off (the flight store's staffingChanged, P5)
 * @param {(frames:object[]) => void} [deps.onFrequencyFrames] a frequencies answer's frames (the hub's deliverEfsp)
 */
function createEfsp({ directory, env = process.env, clock = WALL_CLOCK, wallClock = WALL_CLOCK, currentTheater = () => null,
  isAbsent = () => false, onStaffingChanged = () => {}, onFrequencyFrames = () => {} } = {}) {
  if (!directory) throw new Error('createEfsp: directory is required');
  const storesPath = statePaths('efsp-stores.json', env.CRCSYNC_EFSP_STORES_PATH, env).write;
  const standingPaths = statePaths('efsp-airspaces.json', env.CRCSYNC_EFSP_AIRSPACES_PATH, env);
  const saved = readStoresFile(storesPath);
  const standing = airspaceSchema.loadStandingList({ paths: standingPaths });

  // The RANGES Positions come from the airspaces (facility-ranges.js), so they are set before anything reads a Facility.
  const facility = createKeptFacility({ directory });
  facility.setRangePositionIds(deriveRangePositionIds(saved && saved.airspaces, standing));
  const fallbackFacilityId = loadFallbackFacility({ paths: standingPaths, facilityConfig: facility, derivedIds: DERIVED_FACILITY_IDS });

  const mutationLog = new MutationLog(undefined, { clock, env });
  const codeAllocator = new CodeAllocator({ clock: wallClock }); // a release is timed in wall ms (V26-PLAN-1 Task 2)
  const stores = {};
  for (const entry of REGISTRY) stores[entry.key] = entry.build({ clock, currentTheater, facility, mutationLog, fallbackFacilityId, codeAllocator });
  const airspaceStore = stores.airspaces;
  restoreStores(stores, saved, storesPath);
  if (saved) reconcileAirspaceLogTail(mutationLog, saved.persistedWallAt, clock, airspaceStore);

  const positionStores = createPositionStores({ facility, directory, clock, isAbsent });
  const positionStoreFor = (facilityId) => {
    if (typeof facilityId !== 'string') throw new Error('positionStoreFor needs a facilityId');
    return positionStores.get(facilityId) ?? null;
  };

  let ctx = null;
  // 1A: SFA is gone until stage 4, so no pool frequency is in use by a flight and an admin change names none.
  const serviceFrequencies = createServiceFrequencies({
    facilityConfig: facility,
    onChange: (changed) => { if (ctx) onFrequencyFrames(wire.frequencyChangeFrames(ctx, changed)); },
  });

  let lastBody = null;
  function persist() {
    const body = bodyOf(stores);
    if (body === lastBody) return;
    try {
      writeStoresFile(storesPath, body, wallClock.now());
      lastBody = body;
    } catch (e) {
      log.warn('failed to persist the kept stores', { file: storesPath, error: e.message });
    }
  }
  if (airspaceStore.seed(standing) > 0) persist(); // once per id (ADR 0098 §10); a bad definition stops start-up

  ctx = {
    directory, facility, facilityConfig: facility, airspaceStore, serviceFrequencies, stores, clock, mutationLog,
    positionStoreFor, onStaffingChanged,
    replayCache: new ReplayCache(), // idempotency for the airspace and frequency paths (docs/adr/0081), memory only
  };

  return {
    facility, facilityConfig: facility, airspaceStore, codeAllocator, positionStores, positionStoreFor, serviceFrequencies,
    mutationLog, clock, wallClock,
    /** The controllerId of a /feed user: the hub's own fallback chain, one identity scheme (docs/adr/0029). */
    controllerIdFor: (user) => user.name || user.preferred_username || user.sub || 'unknown',
    handleMessage: (session, msg) => wire.handleMessage(ctx, session, msg, persist),
    /**
     * The HTTP service path into the airspace registry (docs/adr/0098 §9): the skeleton pass a panel op takes, with a
     * service principal (`{ service: 'SQUADRON_ADMIN', sub, name }`) in place of a signed-on session.
     */
    applyAsService: (principal, msg) => {
      const ok = principal && typeof principal.sub === 'string' && principal.sub && typeof principal.name === 'string' && SERVICE_ROWS[principal.service];
      const session = { controllerId: ok ? principal.sub : null, servicePrincipal: ok ? { service: principal.service, sub: principal.sub, name: principal.name } : { service: 'INVALID_PRINCIPAL' } };
      return wire.handleMessage(ctx, session, { ...msg, type: 'efsp-airspace-mutation' }, persist);
    },
    persist,
    /** A closed session past its grace: signed off every Facility. `{ broadcasts }` for the hub. */
    onDisconnect: (session) => signOff(ctx, session.controllerId),
    snapshotFor: (session = null) => wire.snapshotMessage(ctx, session),
    heartbeatStores: () => wire.heartbeatStores(ctx),
    frequencyFrames: () => wire.frequencyFrames(ctx),
  };
}

module.exports = { createEfsp };
