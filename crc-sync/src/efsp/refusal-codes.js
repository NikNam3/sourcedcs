'use strict';

// Every `reason` an `ok:false` answer can carry to a controller: the kept EFSP families' (sign-on, airspaces,
// frequencies, the code allocator, the conflict-alert suppress, the carrier's until Task 16 rebuilds it) and every
// flight refusal (src/flight/refusal.js REFUSALS, the flight wire's `refusal.code`). The client (crc-desktop's
// panel/refusal.js MUTATION_ERROR_MESSAGES) must word each one; tests/refusal-codes.test.mjs fails when source gains a
// refusal code this list lacks, and crc-desktop's efsp-refusal-banner.test.mjs fails when its table lacks a code listed
// here. Audit-only reasons (CRASH_BEFORE_PERSIST, NOT_PERSISTED), per-item skip reasons (EXISTS) and transition reasons
// (JOINED, MISSION_RELOAD, ...) are not refusals and are not listed.
const { REFUSALS } = require('../flight/refusal.js');

const KEPT_CODES = Object.freeze([
  'VALIDATION_ERROR', 'STALE_REV', 'NOT_FOUND', 'NOT_HOLDING_POSITION', 'PERMISSION_DENIED', 'NOT_STAFFED',
  'ALREADY_PRIMARY', 'NOT_OBSERVER', 'INTERNAL_ERROR', 'FREQUENCY_IN_USE',
  // docs/adr/0132 §4: a message whose Facility is not its acting Position's.
  'FACILITY_MISMATCH',
  // docs/wip/DES-SSOT-P05-FREQ.md §5.3: a change crc-sync sends to the SOT that the SOT did not answer.
  'SOT_UNAVAILABLE',
  // V26-PLAN-1 Task 2b: a code a controller typed that another flight holds (the detail names it); the flight's too.
  'CODE_IN_USE',
  // The carrier store's undo guard (carrier-store.js, kept for STATE-MODEL-PLAN-S2 Task 16).
  'UNDO_BLOCKED',
]);

const REFUSAL_CODES = Object.freeze([...new Set([...KEPT_CODES, ...Object.keys(REFUSALS)])]);

module.exports = { KEPT_CODES, REFUSAL_CODES };
