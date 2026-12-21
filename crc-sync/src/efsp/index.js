'use strict';

// The kept EFSP stores (STATE-MODEL-PLAN-S2 Task 14, P3): what the state model still reads of the old EFSP subsystem.
//   facility           kept-facility.js: the old getters over the kept keys of the facility files
//   codeAllocator      the beacon codes (Q35); the flight store reconciles it from the world, this file persists it
//   positionStoreFor   one PositionStore per Facility (position-stores.js): sign-on, Primary, Observer
//   serviceFrequencies the SOT's frequencies.all, followed (docs/adr/0171)
//   stereoRoutes       the SOT's routes.stereo, followed (DES-STEREO §5)
// The codes persist in state/efsp-stores.json (stores.js). Their wire: sign-on and the snapshot (kept-wire.js; the
// snapshot's facilityTopology, facility-topology.js), and two request/answer wires (`answerWires`), the station frequencies'
// change (frequency-wire.js) and OPS's stereo filing (plan-file-wire.js). Every flight is the flight
// runtime's (src/flight-runtime/index.js): the Board, its monitors and its stores are gone (docs/wip/state-model-s2/cut-list.md).

const { CodeAllocator } = require('./code-allocator');
const { createKeptFacility } = require('./kept-facility');
const { createPositionStores } = require('./position-stores');
const { createServiceFrequencies } = require('./service-frequencies');
const { createStereoRoutes } = require('./stereo-routes');
const { createStaffing } = require('../flight-runtime/staffing');
const { stereoDelta } = require('./wire/kept-frames');
const { createFrequencyWire } = require('./frequency-wire');
const { createPlanFileWire } = require('./plan-file-wire');
const { REGISTRY, readStoresFile, restoreStores, bodyOf, writeStoresFile } = require('./stores');
const wire = require('./kept-wire');
const { signOff } = require('./positions-wire');
const { statePaths } = require('../state-paths');
const { WALL_CLOCK } = require('../mission-clock');
const log = require('../log').logger('efsp');

/**
 * @param {object} deps
 * @param {object} deps.directory the facility directory (src/facility/load.js loadFacilities)
 * @param {NodeJS.ProcessEnv} [deps.env] where the files are (CRCSYNC_EFSP_STORES_PATH)
 * @param {{now:()=>number}} [deps.clock] the mission clock (docs/adr/0079)
 * @param {{now:()=>number}} [deps.wallClock] wall time: the code allocator's hour (V26-PLAN-1 Task 2), persistedWallAt
 * @param {(controllerId:string) => boolean} [deps.isAbsent] a closed connection still within the sign-on grace (the hub's)
 * @param {() => void} [deps.onStaffingChanged] after every sign-on or sign-off (the flight store's staffingChanged, P5)
 * @param {(frames:object[]) => void} [deps.onFrames] the frames a SOT answer raises: the frequencies' and the stereo routes' (the
 *   hub's deliverEfsp)
 * @param {{send: Function}|null} [deps.sot] the sot-client OPS files a stereo plan through (DES-STEREO §5); null: none
 */
function createEfsp({ directory, env = process.env, clock = WALL_CLOCK, wallClock = WALL_CLOCK,
  isAbsent = () => false, onStaffingChanged = () => {}, onFrames = () => {}, sot = null } = {}) {
  if (!directory) throw new Error('createEfsp: directory is required');
  const storesPath = statePaths('efsp-stores.json', env.CRCSYNC_EFSP_STORES_PATH, env).write;
  const saved = readStoresFile(storesPath);

  const facility = createKeptFacility({ directory });

  const codeAllocator = new CodeAllocator({ clock: wallClock }); // a release is timed in wall ms (V26-PLAN-1 Task 2)
  const stores = {};
  for (const entry of REGISTRY) stores[entry.key] = entry.build({ codeAllocator });
  restoreStores(stores, saved, storesPath);

  const positionStores = createPositionStores({ facility, directory, clock, isAbsent });
  // The hats a controller works, Primary or covering (consolidation): the flight wire's answer, which filing uses too.
  const { hatsOf } = createStaffing({ directory, positionStores });
  const positionStoreFor = (facilityId) => {
    if (typeof facilityId !== 'string') throw new Error('positionStoreFor needs a facilityId');
    return positionStores.get(facilityId) ?? null;
  };

  let ctx = null;
  // 1A: SFA is gone until stage 4, so no pool frequency is in use by a flight and an admin change names none.
  const serviceFrequencies = createServiceFrequencies({
    facilityConfig: facility,
    onChange: (changed) => { if (ctx) onFrames(wire.frequencyChangeFrames(ctx, changed)); },
  });
  // The stereo routes OPS files from (DES-STEREO §5): the SOT's routes.stereo; a change sends the offered list again.
  const stereoRoutes = createStereoRoutes({ onChange: () => { if (ctx) onFrames([stereoDelta(stereoRoutes.active())]); } });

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

  ctx = { directory, facility, serviceFrequencies, stereoRoutes, positionStoreFor, onStaffingChanged };
  const answerWires = [
    createFrequencyWire({ facility, serviceFrequencies, hatsOf, wallClock }),
    createPlanFileWire({ directory, stereoRoutes, sot, hatsOf, clock, wallClock }),
  ];

  return {
    facility, facilityConfig: facility, codeAllocator, positionStores, positionStoreFor, serviceFrequencies, stereoRoutes,
    clock, wallClock, answerWires,
    /** The controllerId of a /feed user: the hub's own fallback chain, one identity scheme (docs/adr/0029). */
    controllerIdFor: (user) => user.name || user.preferred_username || user.sub || 'unknown',
    handleMessage: (session, msg) => wire.handleMessage(ctx, session, msg),
    persist,
    /** A closed session past its grace: signed off every Facility. `{ broadcasts }` for the hub. */
    onDisconnect: (session) => signOff(ctx, session.controllerId),
    snapshotFor: (session = null) => wire.snapshotMessage(ctx, session),
    frequencyFrames: () => wire.frequencyFrames(ctx),
  };
}

module.exports = { createEfsp };
