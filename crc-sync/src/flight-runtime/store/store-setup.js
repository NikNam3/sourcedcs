'use strict';

// The flight store's start-up pieces (STATE-MODEL-PLAN-S2 Task 9; flight-store.js): its dependencies checked, its file
// paths from `env` (read when the store is made, never at require time), and the history's highest id (S4).

const path = require('path');
const { dirs, writePath } = require('../../state-paths.js');
const { FlightFileError } = require('./persist.js');

const DEPS = ['env', 'clock', 'wallClock', 'directory', 'lookupsFor', 'log', 'codeAllocator'];

/** The store's paths from `env` (read when the store is made, never at require time); flight-ended.jsonl beside the world. */
function pathsOf(env) {
  const world = writePath('flight-world.json', env.CRCSYNC_FLIGHT_WORLD_PATH, env);
  return {
    world,
    ended: path.join(path.dirname(world), 'flight-ended.jsonl'),
    history: writePath('flight-history.jsonl', env.CRCSYNC_FLIGHT_HISTORY_PATH, env),
    archiveDir: env.CRCSYNC_FLIGHT_ARCHIVE_DIR || path.join(dirs(env).stateDir, 'flight-archive'),
  };
}

function checkDeps(deps) {
  for (const k of DEPS) if (deps[k] === undefined || deps[k] === null) throw new Error(`createFlightStore: ${k} is required`);
  if (!Number.isFinite(deps.signOnGraceMs) || deps.signOnGraceMs < 0) throw new Error('createFlightStore: signOnGraceMs is a number of ms >= 0');
  if (typeof deps.log.warn !== 'function' || typeof deps.log.error !== 'function') throw new Error('createFlightStore: log needs warn and error');
}

/** The highest counter number flight-history.jsonl names (S4; mid-review R2 I1), FlightFileError when unreadable. */
function highestLogged(history, file) {
  try { return history.highestId(); } catch (e) { throw new FlightFileError(file, `unreadable: ${e.message}`); }
}

module.exports = { pathsOf, checkDeps, highestLogged };
