'use strict';

// The store's retirement of ENDED records (end review R3a I4): when each end was seen, and the move of the due records
// from the world to flight-ended.jsonl (retire.js decides, ended-log.js writes). The flight store calls it on every
// write and before an undo, so a record past its window has left before the undo looks (NOT_UNDOABLE).
//   restore(world)    at start-up: records the ended log already holds leave the world (a crash between the two writes),
//                     and every other ENDED record counts from now (`startedWall`): the end's wall time is not stored, so
//                     after a restart an end stays undoable up to 15 more minutes, never less
//   noteEnds(item)    each life change of the item: ENDED starts its clock, back to ACTIVE (an undo) or a removed record
//                     stops it
//   retire(world, itemsOf, keep, missionId)  the world without the due records, or null when none is due or the ended
//                     log could not be written (logged once per run of failures; the records stay and are tried again)
//   clear()           the mission reset

const { retireDue, withoutRecords } = require('./retire.js');
const { FlightFileError } = require('./persist.js');

/** @param {{ ended, wallClock: { now() }, log: { error }, startedWall: number }} d ended is ended-log.js's */
function createRetirement({ ended, wallClock, log, startedWall }) {
  const endedAt = new Map();
  let failing = false;

  function restore(world) {
    let logged;
    try { logged = ended.ids(); } catch (e) { throw new FlightFileError(ended.file, `unreadable: ${e.message}`); }
    const back = [...Object.keys(world.flights), ...Object.keys(world.shipAircraft)].filter(id => logged.has(id));
    const out = back.length ? withoutRecords(world, back).world : world;
    for (const fl of [...Object.values(out.flights), ...Object.values(out.shipAircraft)]) if (fl.life.state === 'ENDED') endedAt.set(fl.id, startedWall);
    return out;
  }

  function noteEnds(item) {
    for (const c of item.changes) {
      const id = c.ref.subjectId;
      if (c.ref.type === 'life' && c.to?.state === 'ENDED') endedAt.set(id, wallClock.now());
      else if (c.ref.type === 'life' || (c.ref.type === 'record' && !c.to)) endedAt.delete(id);
    }
  }

  function retire(world, itemsOf, keep, missionId) {
    const wallNow = wallClock.now();
    const due = retireDue({ world, itemsOf, endedAt, wallNow, keep });
    if (due.length === 0) return null;
    const out = withoutRecords(world, due);
    try {
      ended.append(out.gone, missionId, wallNow);
    } catch (e) {
      if (!failing) log.error('ended flights not retired: the ended log is not written', { file: ended.file, err: e.message });
      failing = true;
      return null;
    }
    failing = false;
    for (const id of due) endedAt.delete(id);
    return out.world;
  }

  return { restore, noteEnds, retire, clear: () => endedAt.clear() };
}

module.exports = { createRetirement };
