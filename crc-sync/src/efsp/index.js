'use strict';

// The composition of what the state model still keeps beside the flights (STATE-MODEL-PLAN-S2 Task 14, P3), and its
// `efsp-*` wire:
//   codeAllocator      the beacon codes (Q35, src/codes/); the flight store reconciles it from the world, this file persists it
//   positionStoreFor   one PositionStore per Facility (src/positions/position-stores.js): sign-on, Primary, Observer
//   serviceFrequencies the SOT's frequencies.all, followed (src/frequencies/, docs/adr/0171)
//   stereoRoutes       the SOT's routes.stereo, followed (src/flight-runtime/plans/stereo-routes.js, DES-STEREO §5)
// The codes persist in state/efsp-stores.json (codes/stores.js). Their wire: sign-on and the snapshot (wire.js; the
// snapshot's facilityTopology, facility/wire-topology.js), and three request/answer wires (`answerWires`), the station
// frequencies' change (frequencies/frequency-wire.js), asking for a held Position (positions/position-ask-wire.js) and OPS's stereo filing (flight-runtime/plans/plan-file-wire.js). Every flight is the flight
// runtime's (src/flight-runtime/index.js): the Board, its monitors and its stores are gone (docs/wip/state-model-s2/cut-list.md).

const { CodeAllocator } = require('../codes/code-allocator');
const { createPositionStores } = require('../positions/position-stores');
const { createServiceFrequencies } = require('../frequencies/service-frequencies');
const { createStereoRoutes } = require('../flight-runtime/plans/stereo-routes');
const { createStaffing } = require('../flight-runtime/staffing');
const { stereoDelta } = require('./frames');
const { createFrequencyWire } = require('../frequencies/frequency-wire');
const { createPlanFileWire } = require('../flight-runtime/plans/plan-file-wire');
const { REGISTRY, readStoresFile, restoreStores, bodyOf, writeStoresFile } = require('../codes/stores');
const wire = require('./wire');
const { signOff, positionsFrames, signedOnFrames } = require('../positions/positions-wire');
const { createPositionAsks } = require('../positions/position-ask');
const { createPositionAskWire } = require('../positions/position-ask-wire');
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
 * @param {() => void} [deps.onAsks] the open asks for held Positions changed (the hub's sendPositionAsks)
 * @param {(controllerIds:string[]) => void} [deps.onGiven] Positions went from one controller to another (the hub's positionsGiven)
 * @param {{send: Function}|null} [deps.sot] the sot-client OPS files a stereo plan through (DES-STEREO §5); null: none
 */
function createEfsp({ directory, env = process.env, clock = WALL_CLOCK, wallClock = WALL_CLOCK,
  isAbsent = () => false, onStaffingChanged = () => {}, onFrames = () => {}, onAsks = () => {}, onGiven = () => {}, sot = null } = {}) {
  if (!directory) throw new Error('createEfsp: directory is required');
  const storesPath = statePaths('efsp-stores.json', env.CRCSYNC_EFSP_STORES_PATH, env).write;
  const saved = readStoresFile(storesPath);

  const codeAllocator = new CodeAllocator({ clock: wallClock }); // a release is timed in wall ms (V26-PLAN-1 Task 2)
  const stores = {};
  for (const entry of REGISTRY) stores[entry.key] = entry.build({ codeAllocator });
  restoreStores(stores, saved, storesPath);

  let ctx = null;
  // 1A: SFA is gone until stage 4, so no pool frequency is in use by a flight and an admin change names none.
  const serviceFrequencies = createServiceFrequencies({
    directory,
    onChange: (changed) => { if (ctx) onFrames(wire.frequencyChangeFrames(ctx, changed)); },
  });
  const positionStores = createPositionStores({ directory, serviceFrequencies, clock, isAbsent });
  // The hats a controller works, Primary or covering (consolidation): the flight wire's answer, which filing uses too.
  const { hatsOf } = createStaffing({ directory, positionStores });
  const positionStoreFor = (facilityId) => {
    if (typeof facilityId !== 'string') throw new Error('positionStoreFor needs a facilityId');
    return positionStores.get(facilityId) ?? null;
  };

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

  const asks = createPositionAsks({ directory, positionStoreFor });
  const staffingChanged = () => { asks.prune(); onStaffingChanged(); };
  ctx = { directory, serviceFrequencies, stereoRoutes, positionStoreFor, asks, onStaffingChanged: staffingChanged };
  const answerWires = [
    createFrequencyWire({ directory, serviceFrequencies, hatsOf, wallClock }),
    createPositionAskWire({ directory, asks, wallClock, onAsks,
      onGiven: (ids) => { staffingChanged(); onFrames(positionsFrames(ctx)); onGiven(ids); } }),
    createPlanFileWire({ directory, stereoRoutes, sot, hatsOf, clock, wallClock }),
  ];

  return {
    codeAllocator, positionStores, positionStoreFor, serviceFrequencies, stereoRoutes,
    clock, wallClock, answerWires,
    /** The controllerId of a /feed user: the hub's own fallback chain, one identity scheme (docs/adr/0029). */
    controllerIdFor: (user) => user.name || user.preferred_username || user.sub || 'unknown',
    /** The open asks a session made or has to answer. */
    asksFor: (session) => asks.of(session.controllerId),
    signedOnFrames: (session) => signedOnFrames(ctx, session.controllerId),
    handleMessage: (session, msg) => wire.handleMessage(ctx, session, msg),
    persist,
    /** A closed session past its grace: signed off every Facility. `{ broadcasts }` for the hub. */
    onDisconnect: (session) => signOff(ctx, session.controllerId),
    snapshotFor: (session = null) => wire.snapshotMessage(ctx, session),
    frequencyFrames: () => wire.frequencyFrames(ctx),
  };
}

module.exports = { createEfsp };
