'use strict';

// The refusals of the kept wires (station frequencies, OPS's stereo filing, sign-on, the alert suppress and inhibit, the
// radio link groups): `{ refusal: CODE, detail? }`, the shape every wire refuses with (src/wire/answer.js puts it on the
// wire as `refusal: { code, detail }`). The flight's codes are src/flight/refusal.js's, the airspace's
// src/airspace/refusal.js's. REFUSAL_CODES is all three: tests/refusal-codes.test.mjs fails when source gains a code it
// lacks, and crc-desktop's refusal-words.js words every one of them.
const { REFUSALS } = require('../flight/refusal.js');
const { CODES: AIRSPACE_CODES } = require('../airspace/refusal.js');

const CODES = Object.freeze([
  'VALIDATION_ERROR', 'NOT_FOUND', 'NOT_HOLDING_POSITION', 'PERMISSION_DENIED', 'INTERNAL_ERROR', 'FREQUENCY_IN_USE',
  // docs/adr/0132 §4: a message whose Facility is not its acting Position's.
  'FACILITY_MISMATCH',
  // docs/wip/DES-SSOT-P05-FREQ.md §5.3: a change crc-sync sends to the SOT that the SOT did not answer.
  'SOT_UNAVAILABLE',
  // V26-PLAN-1 Task 2b: a code a controller typed that another flight holds (the detail names it); the flight's too.
  'CODE_IN_USE',
  // docs/wip/DES-STEREO.md §5: OPS's stereo filing (plan-file-wire.js).
  'MAY_NOT_FILE', 'UNKNOWN_STEREO', 'STEREO_INACTIVE',
]);

/** A kept wire's refusal, `{ refusal: code, detail? }`. @throws on a code not in CODES (a programming error) */
function no(code, detail) {
  if (!CODES.includes(code)) throw new Error(`unknown refusal ${code}`);
  return detail === undefined || detail === null ? { refusal: code } : { refusal: code, detail };
}

/** `{ ok: false, refusal }`: an outcome that refuses. */
const refused = (code, detail) => ({ ok: false, refusal: no(code, detail) });

const REFUSAL_CODES = Object.freeze([...new Set([...CODES, ...Object.keys(REFUSALS), ...AIRSPACE_CODES])]);

module.exports = { CODES, no, refused, REFUSAL_CODES };
