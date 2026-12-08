'use strict';

// Who holds a callsign (docs/wip/DES-STATE-MODEL.md §5.1; local: one live record per callsign, case-blind). Read by the
// create (engine/create.js), a split's new records (engine/derive.js) and undo (engine/undo.js, questions.md Q14).

const { compareIds } = require('../requests.js');

/** The relation whose members fly as the lead's flight (relations/formation.js; 2-1-13). */
const FORMATION = 'formation';

/** The callsign as a record keeps it (trimmed, upper-cased), or null when there is none. */
function callsignOf(x) {
  const c = typeof x === 'string' ? x.trim().toUpperCase() : '';
  return c.length > 0 ? c : null;
}

/**
 * The live flight other than `exceptId` that has `callsign` (case-blind), or null: an ACTIVE flight with it, else the
 * lead of a JOINED formation one of whose members has it (2-1-13: the member flies as the formation, and a split gives
 * its record back with that callsign; mid review R1 I4). The lowest id answers, so the answer never depends on the
 * world's key order.
 */
function callsignHolder(world, callsign, exceptId = null) {
  const want = callsignOf(callsign);
  const active = Object.values(world.flights).filter(f => f.id !== exceptId && f.life.state === 'ACTIVE' && callsignOf(f.callsign) === want);
  if (active.length) return active.map(f => f.id).sort(compareIds)[0];
  const joined = Object.values(world.relations).filter(r => r.kind === FORMATION && r.state === 'JOINED'
    && r.values.members.some(m => m.flightId !== exceptId && callsignOf(m.callsign) === want));
  return joined.length ? joined.map(r => r.parties.find(p => p.role === 'lead').flightId).sort(compareIds)[0] : null;
}

module.exports = { callsignOf, callsignHolder };
