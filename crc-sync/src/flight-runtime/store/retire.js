'use strict';

// Which ENDED records leave flight-world.json (end review R3a I4; supervisor ruling, end-review-rulings "Lane A"): a
// record leaves once its end can no longer be undone (S7), that is when its ending item has left the kept items
// (retention.js) or RETIRE_AFTER_MS wall time after the end, whichever comes first. It stays while a relation in force
// names it (its module still has an end step, as end.js and session-view.js read it: a JOINED formation's members) or
// an open request is on it, so the world file never names a flight it lacks. It leaves with every relation not in force
// that names it and every request on it or on such a relation; ended-log.js keeps them for the archive. Pure.
//   retireDue({ world, itemsOf, endedAt, wallNow, keep })  the flight ids to retire, in id order. `itemsOf(id)` the
//                     kept items on a subject (store.items), `endedAt` the wall ms each end was seen (a Map), `keep` the
//                     ids the current item touches (never retired by the item that ended them: its listeners read them)
//   withoutFlights(world, ids)  `{ world, gone: [{ record, relations, requests }] }`, the records written as
//                     record-io.js writes them

const { RELATIONS } = require('../../flight/relations/index.js');
const { isOpen, compareIds } = require('../../flight/requests.js');
const { writeRecord } = require('../../flight/record-io.js');
const { ends } = require('./retention.js');

/** S7: an end is undoable for 15 wall minutes at most (end review R3a I4). */
const RETIRE_AFTER_MS = 15 * 60000;

const byId = (a, b) => compareIds(a.id, b.id);
const names = (rel, id) => rel.parties.some(p => p.flightId === id);
const inForce = (rel) => rel.parties.some(p => typeof p.flightId === 'string' && RELATIONS[rel.kind].onFlightEnded(rel, p.flightId) !== null);

function retireDue({ world, itemsOf, endedAt, wallNow, keep }) {
  const live = Object.values(world.relations).filter(inForce);
  const asked = new Set(Object.values(world.requests).filter(isOpen).map(r => r.subjectId));
  return Object.values(world.flights).filter((fl) => {
    if (fl.life.state !== 'ENDED' || keep.has(fl.id) || asked.has(fl.id) || live.some(rel => names(rel, fl.id))) return false;
    const endKept = itemsOf(fl.id).some(it => ends(it, fl.id));
    return !endKept || wallNow - (endedAt.get(fl.id) ?? wallNow) >= RETIRE_AFTER_MS;
  }).map(fl => fl.id).sort(compareIds);
}

function withoutFlights(world, ids) {
  const flights = { ...world.flights };
  const relations = { ...world.relations };
  const requests = { ...world.requests };
  const gone = ids.map((id) => {
    const record = writeRecord(flights[id]);
    delete flights[id];
    const rels = Object.values(relations).filter(rel => names(rel, id)).sort(byId);
    for (const rel of rels) delete relations[rel.id];
    const relIds = new Set(rels.map(r => r.id));
    const reqs = Object.values(requests).filter(r => r.subjectId === id || relIds.has(r.relation?.id)).sort(byId);
    for (const r of reqs) delete requests[r.id];
    return { record, relations: rels, requests: reqs };
  });
  return { world: { ...world, flights, relations, requests }, gone };
}

module.exports = { RETIRE_AFTER_MS, retireDue, withoutFlights };
