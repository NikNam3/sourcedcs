'use strict';

// flight-ended.jsonl, the session's ENDED records that left flight-world.json (end review R3a I4; retire.js): one line
// per record `{ record, relations, requests, missionId, wallAt }`: the record as record-io.js writeRecord writes it, the
// relations and requests that left the world with it (archive.js's shapes), the session, and the wall ms it left. The
// file sits beside flight-world.json, holds the current session only, and rotates with flight-history.jsonl at a mission
// reset (archive.js moves it beside the archive, which reads the records from it).
// Every write is atomic (atomic-write.js: tmp + rename), so a crash leaves the old file or the new one; the store writes
// it before the world write that drops the records, so a record is always in one of the two files (both, after a
// crash between them: the store then drops the world's copy at start-up, ids()).
//   append(gone, missionId, wallAt)  `gone` is retire.js's list; nothing to add, nothing written
//   entries()                        `{ entries, unreadable }`, oldest first
//   ids()                            the record ids the file holds
//   moveTo(dest)                     the file moves to `dest` and an empty one starts; no file: nothing moves

const fs = require('fs');
const { writeAtomic } = require('./atomic-write.js');
const { textOf, rowsOf, moveFile } = require('./jsonl.js');

/** @param {string} file */
function createEndedLog(file) {
  return {
    file,
    /** @throws the write's error (the caller names the file; the records stay in the world) */
    append(gone, missionId, wallAt) {
      if (gone.length === 0) return;
      const lines = gone.map(g => JSON.stringify({ ...g, missionId, wallAt })).join('\n');
      const text = textOf(file);
      writeAtomic(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${lines}\n`);
    },
    entries() {
      const { rows, unreadable } = rowsOf(textOf(file));
      return { entries: rows, unreadable };
    },
    ids() {
      return new Set(rowsOf(textOf(file)).rows.map(r => r.record?.id).filter(id => typeof id === 'string'));
    },
    moveTo(dest) {
      if (!fs.existsSync(file)) return;
      moveFile(file, dest);
      writeAtomic(file, '');
    },
  };
}

module.exports = { createEndedLog };
