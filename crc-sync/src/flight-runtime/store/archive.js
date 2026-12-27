'use strict';

// The close of an ended mission session (STATE-MODEL-PLAN-S2 S6, Task 9; Review Focus 5; mid-review R2 M1, M10): at a
// mission reset every record of the ended session goes to `<archive dir>/<name>.json` as `{ missionId, records,
// relations, requests, items }` before the world is cleared, and the session's history file moves beside it as
// `<archive dir>/flight-history-<name>.jsonl`; the next session starts an empty flight-history.jsonl. records are the
// flights and ship aircraft (record-io.js writeRecord); places are not the session's, they are re-made at their initial. items are every
// item of the current history file, whole (history-log.js items): the history is rotated per session, so the file
// holds the ended session and nothing else (no mission id filter: two sessions with one id, or none, stay apart).
// The records that left the world during the session (flight-ended.jsonl, ended-log.js; end review R3a I4) are read
// from that file and archived with the world's, their relations and requests too; the file then moves beside the
// archive as `<archive dir>/flight-ended-<name>.jsonl` with the history, and the next session starts an empty one.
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
const endedFile = (dir, name) => path.join(dir, `flight-ended-${name}.jsonl`);

/** The first of `base`, `base-2`, … for which none of the archive, its history and its ended file is taken. */
function freeName(dir, base) {
  const taken = (name) => [archiveFile, historyFile, endedFile].some(f => fs.existsSync(f(dir, name)));
  let name = base;
  for (let n = 2; taken(name); n++) name = `${base}-${n}`;
  return name;
}

/** The session's records, relations and requests: the world's and the ended log's (an id in both: the world's). */
function sessionParts(world, entries) {
  const merge = (fromWorld, fromLog) => {
    const ids = new Set(fromWorld.map(x => x.id));
    return [...fromWorld, ...fromLog.filter(x => !ids.has(x.id))].sort(byId);
  };
  return {
    records: merge([...Object.values(world.flights), ...Object.values(world.shipAircraft)].map(r => writeRecord(r)), entries.map(e => e.record)),
    relations: merge(Object.values(world.relations), entries.flatMap(e => e.relations ?? [])),
    requests: merge(Object.values(world.requests), entries.flatMap(e => e.requests ?? [])),
  };
}

/**
 * @param {{ dir: string, missionId: string|null, world: object, history: object, ended: object, rotate: boolean,
 *           log: { warn, error } }} args history is history-log.js's, ended ended-log.js's; rotate whether the world
 *           file covers its ids
 * @returns {string|null} the archive file written, or null when the session had nothing to archive or the write failed
 */
function closeSession({ dir, missionId, world, history, ended, rotate, log }) {
  const { items, unreadable } = history.items();
  if (unreadable) log.warn('flight history lines not read for the archive', { file: history.file, unreadable });
  const left = ended.entries();
  if (left.unreadable) log.warn('ended flight lines not read for the archive', { file: ended.file, unreadable: left.unreadable });
  const { records, relations, requests } = sessionParts(world, left.entries);
  if (records.length === 0 && items.length === 0 && unreadable === 0 && left.unreadable === 0) return null;
  const name = freeName(dir, baseName(missionId));
  let written = null;
  try {
    const body = { missionId, records, relations, requests, items };
    writeAtomic(archiveFile(dir, name), `${JSON.stringify(body)}\n`);
    written = archiveFile(dir, name);
  } catch (e) {
    log.error('flight archive not written', { dir, missionId, err: e.message });
  }
  if (!rotate) {
    log.error('flight history not rotated: the world file does not cover its ids', { file: history.file });
    return written;
  }
  for (const [file, to] of [[history, historyFile(dir, name)], [ended, endedFile(dir, name)]]) {
    try {
      file.moveTo(to);
    } catch (e) {
      log.error('flight session file not rotated', { file: file.file, to, err: e.message });
    }
  }
  return written;
}

module.exports = { closeSession };
