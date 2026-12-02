'use strict';

// Incirlik's military ATC Position family (authority registry, S3-2): PAR,
// plus the columns L18 adds to civil-atc.js's AP. No RSU (docs/adr/0126: the
// tower works the pattern). Moved from
// permission.js. Registered LAST: it extends AP and the strip-type families' owner
// tables, so everything it extends must already be there. No SFA Position
// (docs/adr/0117): a single frequency approach is a procedure between AP and PAR
// (JO 7610.14A para 7-1-5), not a third controller.

// Every table here is keyed by role and names roles (docs/wip/DES-ROLES.md §4.2).

const { ROLES } = require('../roles');
const { NON_CREATE_OPS, FORMATION_OP_KINDS } = require('../op-kinds');

// Incirlik's radar-approach Positions (docs/adr/0075, 0117, 0126):
// PAR, plus AP's columns. ONE table, one row per role,
// one column per capability (the shape docs/adr/0080 gave the tactical Positions
// and L17 the carrier), and every grant below is DERIVED from it, so no Position
// name is repeated in a second table. Static (P5): read at load, never written.
//
//  ops                 the Strip op kinds the Position holds. Literals over
//                      NON_CREATE_OPS, never a `.filter()` of OP_KINDS (this
//                      module's header: the maximally-permissive trap). None of
//                      them gets a coordination primitive, TOFI, ConvertToArrival
//                      or an airspace-entry op: they sit inside one Facility.
//  createsStripTypes   the strip types it may originate via CreateStrip. None:
//                      PAR's arrive by AP's handoff.
//  ownsStates          { strip type: [states] } this Position works (the "normally owned
//                      by" authority, §3.4), merged into STATE_OWNERS_BY_STRIP_TYPE.
//  requestsRunwayStatus  may SEND RequestRunwayStatus (kinds CLOSE, OPEN,
//                      WORKS; BARRIER_CHANGE is WORKS since L1b). AP asks; only LC closes or opens a
//                      runway (decisions.md H18, S-L1b), so no column here grants
//                      CloseRunway, OpenRunway or any other RUNWAY_STATUS_OP_OWNERS row.
//  handsOffToFinal     may hand an ARRIVAL at INBOUND to the final controller (the
//                      PAR_HANDOFF conversion, par-final.js): the radar approach
//                      controller, who also holds the SFA rotation (para 7-1-5 c)
//  receivesFinal       the role that handoff lands on (the GCA controller)
//  recordsFinalCalls   may record Begin descent, Cleared to land and Landed on a
//                      FINAL Strip (op FinalCall, par-final.js)
const INCIRLIK_CAPABILITIES = {
  [ROLES.AP]: { // AP's own op grant is in positions/civil-atc.js; these are the columns L18 adds to it
    ops: null, createsStripTypes: null, ownsStates: {},
    requestsRunwayStatus: true, handsOffToFinal: true, receivesFinal: false, recordsFinalCalls: false,
  },
  [ROLES.PAR]: {
    ops: [...NON_CREATE_OPS, ...FORMATION_OP_KINDS],
    createsStripTypes: [],
    ownsStates: { FINAL: ['ON_FINAL', 'BOLTER_WAVEOFF'] },
    requestsRunwayStatus: false, handsOffToFinal: false, receivesFinal: true, recordsFinalCalls: true,
  },
};

/** Does `role` hold the boolean column `key` of INCIRLIK_CAPABILITIES? (permission.js's canHandOffToFinal, canRecordFinalCall) */
function incirlikCapOf(role, key) {
  return typeof role === 'string' && Object.prototype.hasOwnProperty.call(INCIRLIK_CAPABILITIES, role) && INCIRLIK_CAPABILITIES[role][key] === true;
}
/** The roles holding a boolean column of INCIRLIK_CAPABILITIES, in table order. */
function _rolesWith(key) {
  return Object.keys(INCIRLIK_CAPABILITIES).filter(r => INCIRLIK_CAPABILITIES[r][key] === true);
}

// Every grant DERIVED from the table, so no role name is repeated below.
const _rows = Object.entries(INCIRLIK_CAPABILITIES);
const family = {
  family: 'incirlik-military',
  roles: _rows.filter(([, row]) => row.ops).map(([role]) => role),
  extends: _rows.filter(([, row]) => !row.ops).map(([role]) => role),
  permissions: Object.fromEntries(_rows.filter(([, row]) => row.ops).map(([role, row]) => [role, new Set(row.ops)])),
  createsStripTypes: Object.fromEntries(_rows.filter(([, row]) => row.createsStripTypes && row.createsStripTypes.length).map(([role, row]) => [role, new Set(row.createsStripTypes)])),
  ownsStates: Object.fromEntries(_rows.map(([role, row]) => [role, row.ownsStates || {}])),
  // The PAR approach values (docs/adr/0130, decisions H153) are the final controller's: the role the final is handed to.
  runwayStatusOwners: { SetParApproach: _rolesWith('receivesFinal') },
  runwayStatusGrants: { RequestRunwayStatus: _rolesWith('requestsRunwayStatus') },
  capabilities: INCIRLIK_CAPABILITIES,
};

module.exports = {
  family, INCIRLIK_CAPABILITIES, incirlikCapOf,
};
