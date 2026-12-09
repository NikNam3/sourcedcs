'use strict';

// The old Board's file in the state dir stops start-up (STATE-MODEL-PLAN-S2 Task 14; Review Focus 1; the human's "no
// coexistence", H201's fresh start): state/efsp-board.json is the old model's, and its non-flight parts carry over only
// through the one-shot tools/split-board.js (DES §11). Nothing is read from it, written over it or deleted here.

const fs = require('fs');
const path = require('path');
const { dirs } = require('../state-paths');

const ADVICE = "is the old model's (ADR 0177): run tools/split-board.js, then delete it";

/** The paths the old Board was read from, each with the name a message gives it: the state dir's, and the old override. */
function oldBoardPaths(env) {
  const out = [{ file: path.join(dirs(env).stateDir, 'efsp-board.json'), name: 'state/efsp-board.json' }];
  const override = env.CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH;
  if (override) out.push({ file: override, name: `${override} (CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH)` });
  return out;
}

/** Throws, naming the old Board file found (end review R3b M6), when one is there. */
function checkNoOldBoard(env) {
  const found = oldBoardPaths(env).find(p => fs.existsSync(p.file));
  if (found) throw new Error(`${found.name} ${ADVICE}`);
}

module.exports = { checkNoOldBoard };
