'use strict';

// The one atomic file write of the flight runtime (STATE-MODEL-PLAN-S2 Task 9): the text goes to `<file>.tmp`, then a
// rename puts it in place, so a reader (or a restart after a crash) sees the old file or the new one, never half of
// one (ADR 0041). The directory is made first (state-paths.js ensureDirFor: the state directory is a volume and may be
// absent). On a failed write the tmp file is removed and the error is thrown to the caller, which names the file.

const fs = require('fs');
const { ensureDirFor } = require('../../state-paths.js');

/**
 * @param {string} file the path to write
 * @param {string} text the whole new content
 * @throws the write's or the rename's error (the tmp file removed)
 */
function writeAtomic(file, text) {
  ensureDirFor(file);
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* the original error is the one to report */ }
    throw e;
  }
}

module.exports = { writeAtomic };
