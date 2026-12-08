'use strict';

// The old Board's file in the state dir stops start-up (STATE-MODEL-PLAN-S2 Task 14; Review Focus 1; the human's "no
// coexistence", H201's fresh start): state/efsp-board.json is the old model's, and its non-flight parts carry over only
// through the one-shot tools/split-board.js (DES §11). Nothing is read from it, written over it or deleted here.

const fs = require('fs');
const path = require('path');
const { dirs } = require('../state-paths');

const MESSAGE = "state/efsp-board.json is the old model's (ADR 0177): run tools/split-board.js, then delete it";

/** The paths the old Board was read from: the state dir's, and the old override when it is still set. */
function oldBoardPaths(env) {
  return [path.join(dirs(env).stateDir, 'efsp-board.json'), env.CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH].filter(Boolean);
}

/** Throws MESSAGE when an old Board file is there. */
function checkNoOldBoard(env) {
  if (oldBoardPaths(env).some(p => fs.existsSync(p))) throw new Error(MESSAGE);
}

module.exports = { MESSAGE, oldBoardPaths, checkNoOldBoard };
