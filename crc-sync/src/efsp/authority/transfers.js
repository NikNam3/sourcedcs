'use strict';

// Every transfer a rule can make, as (sender roles -> receiving role) rows (docs/adr/0172 §3, docs/wip/DES-ROLES.md §4.2).
// A rule names the receiving ROLE; which Position that is comes from configuration (facility-directory.js receiverFor:
// the one Position with the role in the Facility, else the facility file's `receivers`). This table exists so start-up can
// check the files against the rules (facility-schema-receivers.js checkTransfers): wherever a Facility has several
// Positions of a role some rule transfers to, every Position that can send it there must have a `receivers` entry.
//
// Composed, never hand-written, from the tables that make the transfers:
//  - NLA          each strip-type family's `transfersTo` ({ state: role }); the senders are that state's owners
//  - CARRIER      carrier/handoffs.js's CARRIER_HANDOFFS rows whose `to` is a list (not 'SAME'); `ordered` for TO_APPROACH
//                 only, the lanes fed alternately in push order (DES-ROLES §8b)
//  - FINAL        the PAR handoff: roles with `handsOffToFinal` -> roles with `receivesFinal` (positions/incirlik-military.js)
//  - TOFI_ANSWER  the tactical `tofiAnsweredBy` column: the owner's role -> the answering role (positions/tactical.js)
//
// A sender of the receiving role itself is left out of `from`: a GC working a HELD departure keeps it at PUSHBACK, which
// is no transfer (departure.js), and a Marshal's ABORT_TO_STACK stays with the Marshal. A row whose senders are then none
// is dropped. `source` names the rule the row comes from, for the start-up message.

const authority = require('./index');
const { CARRIER_HANDOFFS } = require('../carrier/handoffs');

/** The one ordered transfer: the Marshal feeds the approach lanes in push order (carrier/handoffs.js laneFor). */
const ORDERED_CARRIER_HANDOFFS = Object.freeze(['TO_APPROACH']);

function _row(source, from, to, via, ordered = false) {
  const senders = [...new Set(from)].filter(r => r !== to);
  return senders.length ? Object.freeze({ source, from: Object.freeze(senders), to, via, ordered }) : null;
}

function _rolesWithCapability(key) {
  return authority.registeredRoles().filter(r => authority.capabilitiesForRole(r).capabilities[key] === true);
}

function composeTransfers() {
  const rows = [];
  for (const stripType of authority.stripTypeNames()) {
    const family = authority.stripTypeFamily(stripType);
    for (const [state, to] of Object.entries(family.transfersTo || {})) {
      rows.push(_row(`${stripType} ${state}`, authority.stateOwners(stripType, state), to, 'NLA'));
    }
  }
  for (const [kind, h] of Object.entries(CARRIER_HANDOFFS)) {
    if (!Array.isArray(h.to)) continue;
    for (const to of h.to) rows.push(_row(kind, h.from, to, 'CARRIER', ORDERED_CARRIER_HANDOFFS.includes(kind))); // not a Position id: the `via` kind
  }
  const finalSenders = _rolesWithCapability('handsOffToFinal');
  for (const to of _rolesWithCapability('receivesFinal')) rows.push(_row('PAR_HANDOFF', finalSenders, to, 'FINAL'));
  for (const role of authority.registeredRoles()) {
    const to = authority.capabilitiesForRole(role).capabilities.tofiAnsweredBy;
    if (to) rows.push(_row('TOFI answer', [role], to, 'TOFI_ANSWER'));
  }
  return Object.freeze(rows.filter(Boolean));
}

/** @type {ReadonlyArray<{source:string, from:string[], to:string, via:'NLA'|'CARRIER'|'FINAL'|'TOFI_ANSWER', ordered:boolean}>} */
const TRANSFERS = composeTransfers();

module.exports = { TRANSFERS };
