'use strict';

// Why a change of an area was not made, as its ack carries it: `{ refusal: CODE, detail?, by?, candidates?, conflict? }`. ENT's own
// refusals are the flight engine's (src/flight/refusal.js) and go through as they are.

const CODES = Object.freeze(['UNKNOWN_AIRSPACE', 'NOT_YOURS', 'NOT_BOOKABLE', 'ALREADY_HOT', 'AIRSPACE_COLD', 'BAD_BLOCK', 'BAD_TIME', 'BAD_WORD',
  'CHOOSE', 'CONFLICT', 'NO_STRIP', 'OVER', 'SOT_UNAVAILABLE', 'SOT_REFUSED']);

function no(code, extra = {}) {
  if (!CODES.includes(code)) throw new Error(`unknown airspace refusal ${code}`);
  return { refusal: code, ...extra };
}

const isNo = (x) => typeof x?.refusal === 'string';

module.exports = { CODES, no, isNo };
