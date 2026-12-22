'use strict';

// flight-ended.jsonl, the session's ENDED records that left flight-world.json (end review R3a I4; retire.js): one line
// per record `{ record, relations, requests, missionId, wallAt }`: the record as record-io.js writeRecord writes it, the
// relations and requests that left the world with it (archive.js's shapes), the session, and the wall ms it left. The
// file sits beside flight-world.json, holds the current session only, and rotates with flight-history.jsonl at a mission
// reset (archive.js moves it beside the archive, which reads the records from it).
// Append only, like flight-history.jsonl (supervisor, after the end fix): a line that does not parse (a crash inside an
// append) is skipped on read, and the first append after start puts a newline after it (jsonl.js tornTail). The store
// appends before the world write that drops the records (flight-world.json stays tmp + rename), so a record is always
// in one of the two files: both after a crash between them (the store then drops the world's copy at start-up, ids()),
// the world only after a torn line (it retires again).
//   append(gone, missionId, wallAt)  `gone` is retire.js's list; nothing to add, nothing written
//   entries()                        `{ entries, unreadable }`, oldest first
//   ids()                            the record ids the file holds
//   moveTo(dest)                     the file moves to `dest` and an empty one starts; no file: nothing moves

const fs = require('fs');
const { ensureDirFor } = require('../../state-paths.js');
const { textOf, rowsOf, tornTail, moveFile } = require('./jsonl.js');

/** @param {string} file */
function createEndedLog(file) {
  let tailChecked = false;
  return {
    file,
    /** @throws the write's error (the caller names the file; the records stay in the world) */
    append(gone, missionId, wallAt) {
      if (gone.length === 0) return;
      ensureDirFor(file);
      const lead = !tailChecked && tornTail(file) ? '\n' : '';
      fs.appendFileSync(file, `${lead}${gone.map(g => `${JSON.stringify({ ...g, missionId, wallAt })}\n`).join('')}`);
      tailChecked = true;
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
      fs.writeFileSync(file, '');
      tailChecked = true;
    },
  };
}

module.exports = { createEndedLog };
