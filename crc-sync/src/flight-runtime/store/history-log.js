'use strict';

// flight-history.jsonl, the audit of the flight world (docs/wip/DES-STATE-MODEL.md §7; STATE-MODEL-PLAN-S2 Task 9): one
// history item per line, as apply/undo/recheck answered it, plus `missionId` (the session it belongs to) and `wallAt`
// (wall ms when it was written; the item's own `at` is mission time, ADR 0079). Append only: a mission reset keeps the
// old lines (S6), and the archive of an ended mission is read from here (questions.md Q34), so flight-world.json need
// keep only what undo and the snapshot read.

const fs = require('fs');
const { ensureDirFor } = require('../../state-paths.js');

/**
 * @param {string} file the jsonl path
 * @returns {{ append(item, missionId, wallAt): void, itemsOf(missionId): { items: object[], unreadable: number } }}
 */
function createHistoryLog(file) {
  return {
    /** @throws the append's error (the caller names the file) */
    append(item, missionId, wallAt) {
      ensureDirFor(file);
      fs.appendFileSync(file, `${JSON.stringify({ ...item, missionId, wallAt })}\n`);
    },
    /**
     * Every item of `missionId`, oldest first, without the two log keys. A line that does not parse is skipped and
     * counted (the audit is append-only text: a torn last line after a crash must not lose the archive).
     * @returns {{ items: object[], unreadable: number }}
     */
    itemsOf(missionId) {
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
        if (e.code === 'ENOENT') return { items: [], unreadable: 0 };
        throw e;
      }
      const items = [];
      let unreadable = 0;
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        let row;
        try { row = JSON.parse(line); } catch { unreadable += 1; continue; }
        if (row === null || typeof row !== 'object' || row.missionId !== missionId) continue;
        const { missionId: _m, wallAt: _w, ...item } = row;
        items.push(item);
      }
      return { items, unreadable };
    },
  };
}

module.exports = { createHistoryLog };
