'use strict';

// The archive of an ended mission session (STATE-MODEL-PLAN-S2 S6, Task 9; Review Focus 5): at a mission reset every
// record of the ended session goes to `<archive dir>/<missionId>.json` as `{ missionId, records, relations, requests,
// items }` before the world is cleared. records are the flights (record-io.js writeRecord); places are not the
// session's, they are re-made at their initial. items are every item of that session, read from flight-history.jsonl
// (history-log.js itemsOf; questions.md Q34: the world file keeps only the last ones). Ruling (lane B): a session with no
// record and no item writes no archive (a reset at start-up has nothing to keep); a session with no mission id is
// archived as `no-mission`; a name already taken (the same mission loaded twice) gets `-2`, `-3`, …, never overwritten.

const fs = require('fs');
const path = require('path');
const { writeRecord } = require('../../flight/record-io.js');
const { compareIds } = require('../../flight/requests.js');
const { writeAtomic } = require('./atomic-write.js');

const byId = (a, b) => compareIds(a.id, b.id);

/** A file name for `missionId`: letters, digits, `.`, `_` and `-` kept, anything else `_`. */
const baseName = (missionId) => (missionId === null ? 'no-mission' : missionId.replace(/[^A-Za-z0-9._-]/g, '_'));

function freeName(dir, base) {
  let name = `${base}.json`;
  for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = `${base}-${n}.json`;
  return path.join(dir, name);
}

/**
 * @param {{ dir: string, missionId: string|null, world: object, items: object[] }} args
 * @returns {string|null} the archive file written, or null when the session had nothing to archive
 * @throws the write's error
 */
function archiveMission({ dir, missionId, world, items }) {
  const records = Object.values(world.flights).sort(byId).map(r => writeRecord(r));
  if (records.length === 0 && items.length === 0) return null;
  const file = freeName(dir, baseName(missionId));
  const body = { missionId, records, relations: Object.values(world.relations).sort(byId),
    requests: Object.values(world.requests).sort(byId), items };
  writeAtomic(file, `${JSON.stringify(body)}\n`);
  return file;
}

module.exports = { archiveMission };
