'use strict';

// The close of an ended mission session (STATE-MODEL-PLAN-S2 S6, Task 9; Review Focus 5; mid-review R2 M1, M10): at a
// mission reset every record of the ended session goes to `<archive dir>/<name>.json` as `{ missionId, records,
// relations, requests, items }` before the world is cleared, and the session's history file moves beside it as
// `<archive dir>/flight-history-<name>.jsonl`; the next session starts an empty flight-history.jsonl. records are the
// flights (record-io.js writeRecord); places are not the session's, they are re-made at their initial. items are every
// item of the current history file, whole (history-log.js items): the history is rotated per session, so the file
// holds the ended session and nothing else (no mission id filter: two sessions with one id, or none, stay apart).
// The store persists the world before it closes the session (`rotate`): the history leaves only once the world file's
// `ids.next` covers every id in it (S4). When that write failed the history stays where it is, logged, and the next
// session's archive holds both sessions' lines: an archive too wide is better than an id handed out twice.
// Ruling (lane B): a session with no record and no item writes no archive (a reset at start-up has nothing to keep); a
// session with no mission id is archived as `no-mission`; a name already taken (the same mission loaded twice) gets
// `-2`, `-3`, …, never overwritten (the archive and its history file both free). A failed archive write or move is
// logged with its file and does not stop the reset.

const fs = require('fs');
const path = require('path');
const { writeRecord } = require('../../flight/record-io.js');
const { compareIds } = require('../../flight/requests.js');
const { writeAtomic } = require('./atomic-write.js');

const byId = (a, b) => compareIds(a.id, b.id);

/** A file name for `missionId`: letters, digits, `.`, `_` and `-` kept, anything else `_`. */
const baseName = (missionId) => (missionId === null ? 'no-mission' : missionId.replace(/[^A-Za-z0-9._-]/g, '_'));

const archiveFile = (dir, name) => path.join(dir, `${name}.json`);
const historyFile = (dir, name) => path.join(dir, `flight-history-${name}.jsonl`);

/** The first of `base`, `base-2`, … for which neither the archive nor its history file is taken. */
function freeName(dir, base) {
  const taken = (name) => fs.existsSync(archiveFile(dir, name)) || fs.existsSync(historyFile(dir, name));
  let name = base;
  for (let n = 2; taken(name); n++) name = `${base}-${n}`;
  return name;
}

/**
 * @param {{ dir: string, missionId: string|null, world: object, history: object, rotate: boolean,
 *           log: { warn, error } }} args history is history-log.js's; rotate whether the world file covers its ids
 * @returns {string|null} the archive file written, or null when the session had nothing to archive or the write failed
 */
function closeSession({ dir, missionId, world, history, rotate, log }) {
  const { items, unreadable } = history.items();
  if (unreadable) log.warn('flight history lines not read for the archive', { file: history.file, unreadable });
  const records = Object.values(world.flights).sort(byId).map(r => writeRecord(r));
  if (records.length === 0 && items.length === 0 && unreadable === 0) return null;
  const name = freeName(dir, baseName(missionId));
  let written = null;
  try {
    const body = { missionId, records, relations: Object.values(world.relations).sort(byId),
      requests: Object.values(world.requests).sort(byId), items };
    writeAtomic(archiveFile(dir, name), `${JSON.stringify(body)}\n`);
    written = archiveFile(dir, name);
  } catch (e) {
    log.error('flight archive not written', { dir, missionId, err: e.message });
  }
  if (!rotate) {
    log.error('flight history not rotated: the world file does not cover its ids', { file: history.file });
    return written;
  }
  try {
    history.moveTo(historyFile(dir, name));
  } catch (e) {
    log.error('flight history not rotated', { file: history.file, to: historyFile(dir, name), err: e.message });
  }
  return written;
}

module.exports = { closeSession };
