'use strict';

// flight-history.jsonl, the audit of the flight world (docs/wip/DES-STATE-MODEL.md §7; STATE-MODEL-PLAN-S2 Task 9): one
// history item per line, as apply/undo/recheck answered it, plus `missionId` (the session it belongs to) and `wallAt`
// (wall ms when it was written; the item's own `at` is mission time, ADR 0079). Append only, and the
// file is rotated per session (mid-review R2 M10): the archive of an ended session is read from it whole (questions.md
// Q34; archive.js), then it moves into the archive folder and the next session starts an empty file, so
// flight-world.json need keep only what undo and the snapshot read, and no reset reads more than one session.
// A line that does not parse is skipped and counted: the audit is append-only text, and a crash inside an append leaves
// a torn last line. The first append after the log is made puts a newline after such a line, so the next line starts on
// its own. highestId() answers the highest counter number any line names (S4; mid-review R2 I1): the store starts its
// id counter above it, so an id handed out before a world write that never landed is not handed out again.

const fs = require('fs');
const { ensureDirFor } = require('../../state-paths.js');
const { numberOf } = require('./ids.js');

/** The text of `file`, or '' when there is none. */
function textOf(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return '';
    throw e;
  }
}

/** Every parsed row of `text` and the count of lines that do not parse. */
function rowsOf(text) {
  const rows = [];
  let unreadable = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { unreadable += 1; continue; }
    if (row === null || typeof row !== 'object' || Array.isArray(row)) { unreadable += 1; continue; }
    rows.push(row);
  }
  return { rows, unreadable };
}

/** Every counter id a stored item names: its own, its cause's and its changes' refs. */
function idsOf(row) {
  const out = [row.id];
  if (row.cause && typeof row.cause === 'object') out.push(row.cause.subjectId, row.cause.undo, row.cause.request);
  if (Array.isArray(row.changes)) for (const c of row.changes) out.push(c?.ref?.subjectId, c?.ref?.id);
  return out;
}

/** Whether `file` is there and its last byte is not a newline (a torn append). */
function tornTail(file) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
  try {
    const { size } = fs.fstatSync(fd);
    if (size === 0) return false;
    const last = Buffer.alloc(1);
    fs.readSync(fd, last, 0, 1, size - 1);
    return last[0] !== 0x0a;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * @param {string} file the jsonl path
 * @returns {{ file: string, append(item, missionId, wallAt): void, items(): { items: object[], unreadable: number },
 *             highestId(): number, moveTo(dest): void }}
 */
function createHistoryLog(file) {
  let tailChecked = false;
  return {
    file,
    /** @throws the append's error (the caller names the file) */
    append(item, missionId, wallAt) {
      ensureDirFor(file);
      const lead = !tailChecked && tornTail(file) ? '\n' : '';
      fs.appendFileSync(file, `${lead}${JSON.stringify({ ...item, missionId, wallAt })}\n`);
      tailChecked = true;
    },
    /**
     * Every item of the file, oldest first, without the two log keys.
     * @returns {{ items: object[], unreadable: number }}
     */
    items() {
      const { rows, unreadable } = rowsOf(textOf(file));
      return { items: rows.map(({ missionId: _m, wallAt: _w, ...item }) => item), unreadable };
    },
    /**
     * Move the file to `dest` (the session's archive) and start an empty one. No file: nothing to move.
     * @throws the move's error (the file is then still where it was)
     */
    moveTo(dest) {
      if (!fs.existsSync(file)) return;
      ensureDirFor(dest);
      try { fs.renameSync(file, dest); } catch (e) {
        if (e.code !== 'EXDEV') throw e;
        fs.copyFileSync(file, dest, fs.constants.COPYFILE_EXCL);
        fs.rmSync(file);
      }
      fs.writeFileSync(file, '');
      tailChecked = true;
    },
    /** @returns {number} the highest counter number a readable line names, 0 when none (an unreadable file throws) */
    highestId() {
      let high = 0;
      for (const row of rowsOf(textOf(file)).rows) {
        for (const id of idsOf(row)) {
          const n = numberOf(id);
          if (n !== null && n > high) high = n;
        }
      }
      return high;
    },
  };
}

module.exports = { createHistoryLog };
