'use strict';

// Every `reason` an `ok:false` ack can carry to a controller (the five ack families and the Board). The client
// (crc-desktop's panel/refusal.js MUTATION_ERROR_MESSAGES) must word each one; tests/refusal-codes.test.mjs fails when
// source gains a refusal code this list lacks, and crc-desktop's efsp-refusal-banner.test.mjs fails when its table
// lacks a code listed here. Audit-only reasons (CRASH_BEFORE_PERSIST, NOT_PERSISTED), per-item skip reasons (EXISTS)
// and transition reasons (JOINED, MISSION_RELOAD, ...) are not refusals and are not listed.
const REFUSAL_CODES = Object.freeze([
  'VALIDATION_ERROR', 'STALE_REV', 'NOT_FOUND', 'NLA_INHIBITED', 'NO_RECEIVING_POSITION', 'NOT_HOLDING_POSITION',
  'NOT_OWNER', 'PERMISSION_DENIED', 'NOT_STAFFED', 'ALREADY_PRIMARY', 'NOT_OBSERVER', 'ASSIGNMENT_REQUIRED',
  'BAY_FULL', 'UNDO_BLOCKED', 'UNDO_UNAVAILABLE', 'INTERNAL_ERROR', 'FREQUENCY_IN_USE',
  // docs/adr/0132 §4: a message whose Facility is not its acting Position's.
  'FACILITY_MISMATCH',
  // docs/wip/DES-SSOT-P05-FREQ.md §5.3: a change crc-sync sends to the SOT that the SOT did not answer.
  'SOT_UNAVAILABLE',
  // docs/adr/0172 §3: a hand-off to a role the facility file gives several receivers needs the controller's pick, in the list.
  'RECEIVER_REQUIRED', 'NOT_A_RECEIVER',
  // docs/wip/DES-ROLES.md §4.2a: a HANDOFF to a Position the topology keys (departureHandoff, arrivalFrom) do not name.
  'NOT_IN_TOPOLOGY',
  // docs/adr/0174: a takeoff clearance with no release, or a void one.
  'RELEASE_REQUIRED', 'RELEASE_VOID',
  // docs/adr/0174: a release answer or switch from a Position that does not release that field's departures.
  'NOT_RELEASE_POSITION',
  // V26-PLAN-1 Task 2b: a code a controller typed into Block 5 that another flight holds (the detail names it).
  'CODE_IN_USE',
]);

module.exports = { REFUSAL_CODES };
