'use strict';

// The states of an ATC contact on this scope: whose flight it is, what is being exchanged about it and what this controller has read of
// it (crc-sync docs/adr/0088; EuroScope's names in brackets). CONTACT_STATES is the whole machine: how a contact in a state is drawn and
// what a click on it does. The server's facts (atc-relation.js) decide between them; what is kept here is only what this scope has seen
// happen and what was read. None of it is synced: each scope reads for itself, as on STARS.

/**
 * `block`: STARS's block. `colour`: a key of atc-scope.js's palettes (`offer` falls back to `own`). `click`: what a click answers, and
 * `reads` / `opens` what it changes here; without them the caller acts (it accepts).
 */
export const CONTACT_STATES = Object.freeze({
  PRIMARY:         { block: 'NONE', colour: 'other' },                                                              // no code
  CODE:            { block: 'LDB', colour: 'other' },                                                               // a code, no flight [uncorrelated]
  OTHER:           { block: 'PDB', colour: 'other', click: 'EXPAND', opens: true },                                 // somebody else's [non-concerned]
  OPENED:          { block: 'FDB', colour: 'other', click: 'COLLAPSE', opens: false },                              // the same, opened by a click
  OFFERED:         { block: 'FDB', colour: 'offer', flash: true, click: 'ACCEPT_HANDOFF' },                         // [transfer to me]
  MINE:            { block: 'FDB', colour: 'own' },                                                                 // [assumed]
  ASIDE:           { block: 'PDB', colour: 'own' },                                                                 // mine, worked on another map (maps/top-down.js)
  SENT:            { block: 'FDB', colour: 'own', click: 'HANDOFF_GREEN', reads: 'sent' },                          // just left me [redundant]
  SENT_READ:       { block: 'FDB', colour: 'other', click: 'HANDOFF_PDB', reads: 'sent' },
  POINTED_OUT:     { block: 'FDB', colour: 'pointout', flash: true, tag: 'PO', click: 'ACCEPT_POINT_OUT' },
  POINT_OUT_TAKEN: { block: 'FDB', colour: 'pointout', tag: 'PO', click: 'POINT_OUT_GREEN', reads: 'pointOut' },
  POINT_OUT_READ:  { block: 'FDB', colour: 'other', click: 'POINT_OUT_PDB', reads: 'pointOut' },
});

/** How far a finished exchange was read: a click steps it on. */
const READ_ON = { NEW: 'READ', READ: 'DONE' };

const _flights = new Map();   // flightId -> { mine, transferredAt, sent: null|'NEW'|'READ'|'DONE', opened }
const _pointOuts = new Map(); // point-out id -> { state, answeredAt, read: null|'NEW'|'READ'|'DONE' }

const fresh = (mine) => ({ mine, transferredAt: null, sent: null, opened: false });

/**
 * Notes whose the flight is, and stamps `rel.transferredAt` when this scope sees it stop being mine: an accepted handoff or a move inside
 * the Facility. One that was another's when the scope first looked is old news and stays null.
 */
export function noteOwnership(rel, now) {
  rel.transferredAt = null;
  if (!rel.associated) return rel;
  const seen = _flights.get(rel.flightId);
  if (rel.mine || !seen) _flights.set(rel.flightId, fresh(rel.mine));
  else if (seen.mine) Object.assign(seen, { mine: false, transferredAt: now, sent: 'NEW' });
  rel.transferredAt = _flights.get(rel.flightId).transferredAt;
  return rel;
}

/** Notes a point-out's state. Only an answer this scope saw come is new; else every reconnect would flash each one ever approved. */
function notePointOut({ id, state }, now) {
  const seen = _pointOuts.get(id);
  if (!seen) _pointOuts.set(id, { state, answeredAt: null, read: state === 'APPROVED' ? 'DONE' : null });
  else if (seen.state !== state) _pointOuts.set(id, { state, answeredAt: seen.state === 'PROPOSED' ? now : null, read: seen.state === 'PROPOSED' ? 'NEW' : 'DONE' });
  return _pointOuts.get(id);
}

/** When this scope saw the point-out answered, or null. */
export const answeredAt = (pointOut, now) => notePointOut(pointOut, now).answeredAt;

/** @param {object} rel atcRelation(), after noteOwnership() @param {boolean} hasCode @returns {string} a key of CONTACT_STATES */
export function contactState(rel, hasCode, now) {
  if (!rel.associated) return hasCode ? 'CODE' : 'PRIMARY';
  const { sent, opened } = _flights.get(rel.flightId) ?? {};
  const pointOut = rel.poIn && (rel.poIn.state === 'PROPOSED' ? (notePointOut(rel.poIn, now), 'PROPOSED') : notePointOut(rel.poIn, now).read);
  if (rel.handoffIn) return 'OFFERED';
  if (pointOut === 'PROPOSED') return 'POINTED_OUT';
  if (pointOut === 'NEW') return 'POINT_OUT_TAKEN';
  if (rel.mine) return rel.place === 'ASIDE' ? 'ASIDE' : 'MINE';
  if (sent === 'NEW') return 'SENT';
  if (sent === 'READ') return 'SENT_READ';
  if (pointOut === 'READ') return 'POINT_OUT_READ';
  return opened ? 'OPENED' : 'OTHER';
}

/** A click on a contact in this state: what is kept here changes. @returns {string} what it did or asks the caller to do, 'NONE' */
export function clickState(state, rel) {
  const { click = 'NONE', reads, opens } = CONTACT_STATES[state];
  if (!_flights.has(rel.flightId)) _flights.set(rel.flightId, fresh(rel.mine));
  const flight = _flights.get(rel.flightId);
  if (reads === 'sent') flight.sent = READ_ON[flight.sent];
  if (reads === 'pointOut') { const p = _pointOuts.get(rel.poIn.id); p.read = READ_ON[p.read]; }
  if (opens !== undefined) flight.opened = opens;
  return click;
}

export function _resetContactStatesForTest() { _flights.clear(); _pointOuts.clear(); }
