'use strict';

// Every `reason` an `ok:false` answer can carry to a controller: the kept EFSP families' (sign-on,
// frequencies, the code allocator, the conflict-alert suppress; the carrier's went with its runtime, H204) and every
// flight refusal (src/flight/refusal.js REFUSALS, the flight wire's `refusal.code`) and every airspace one (src/airspace/refusal.js CODES). tests/refusal-codes.test.mjs fails
// when source gains a refusal code this list lacks; crc-desktop's tests/refusal-sentence.test.mjs fails when its
// panels/efsp/panel/refusal.js MUTATION_ERROR_MESSAGES lacks a KEPT_CODES code or words one no kept family sends. The
// flight codes are worded by the stage-3 client. Audit-only reasons (CRASH_BEFORE_PERSIST, NOT_PERSISTED), per-item skip reasons (EXISTS) and transition reasons
// (JOINED, MISSION_RELOAD, ...) are not refusals and are not listed.
const { REFUSALS } = require('../flight/refusal.js');
const { CODES: AIRSPACE_CODES } = require('../airspace/refusal.js');

const KEPT_CODES = Object.freeze([
  'VALIDATION_ERROR', 'NOT_FOUND', 'NOT_HOLDING_POSITION', 'PERMISSION_DENIED', 'NOT_STAFFED',
  'ALREADY_PRIMARY', 'NOT_OBSERVER', 'INTERNAL_ERROR', 'FREQUENCY_IN_USE',
  // docs/adr/0132 §4: a message whose Facility is not its acting Position's.
  'FACILITY_MISMATCH',
  // docs/wip/DES-SSOT-P05-FREQ.md §5.3: a change crc-sync sends to the SOT that the SOT did not answer.
  'SOT_UNAVAILABLE',
  // V26-PLAN-1 Task 2b: a code a controller typed that another flight holds (the detail names it); the flight's too.
  'CODE_IN_USE',
  // docs/wip/DES-STEREO.md §5: OPS's stereo filing (wire/families/plan-file.js).
  'MAY_NOT_FILE', 'UNKNOWN_STEREO', 'STEREO_INACTIVE',
]);

const REFUSAL_CODES = Object.freeze([...new Set([...KEPT_CODES, ...Object.keys(REFUSALS), ...AIRSPACE_CODES])]);

module.exports = { KEPT_CODES, REFUSAL_CODES };
