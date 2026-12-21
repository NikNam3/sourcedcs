'use strict';

// The US special Mode 3/A codes: never minted by crc-sync's allocator (code-allocator.js, V26-PLAN-1 Task 2).
//
// Source: the FAA JO 7110.66 national beacon code allocation, as summarised on Wikipedia, "List of transponder codes",
// United States section, read 2026-12-03. Only the codes a US facility may not hand out as a discrete code are here; the
// hand-entry refusals stay code-allocator.js's RESERVED_CODES, a subset of this table.
//
// Every non-discrete code (the last two digits 00, "xx00") is excluded as well, by rule rather than by row.

const US_SPECIAL_RANGES = Object.freeze([
  // [first, last, why] in octal code strings, inclusive
  ['0000', '0000', 'not a valid discrete code'],
  ['1200', '1277', 'VFR, gliders, DVFR, firefighting, CPME, ADIZ, SAR'],
  ['4000', '4000', 'military, restricted and warning areas, VR routes'],
  ['4400', '4477', 'above FL600, law enforcement, weather reconnaissance'],
  ['5061', '5062', 'Potomac TRACON special'],
  ['7400', '7400', 'UAS lost link'],
  ['7500', '7577', 'hijack, CONR'],
  ['7600', '7607', 'lost communications, FAA special'],
  ['7700', '7707', 'emergency, FAA special'],
  ['7777', '7777', 'military interceptor operations, monitor only'],
].map(([a, b, why]) => Object.freeze({ first: parseInt(a, 8), last: parseInt(b, 8), why })));

/** A valid octal code string that is non-discrete (xx00) or in a US special range. */
function isUsSpecialCode(code) {
  const n = parseInt(code, 8);
  if (n % 0o100 === 0) return true;
  return US_SPECIAL_RANGES.some((r) => n >= r.first && n <= r.last);
}

// The codes many aircraft squawk at once and no flight holds as its own (V26-PLAN-1 Task 2b, controller ruling
// 2026-12-03): every non-discrete xx00 code (1200 VFR and 4000 military among them), 1202 gliders, 1255 firefighting,
// 1277 search and rescue. A controller may type one that another flight holds; every other code, a US special one
// included (1203-1272, 4401-4477, 5061, 5062, ...), is refused when held, like any discrete code.
const SHARED_CODES = Object.freeze(['1200', '1202', '1255', '1277', '4000']);

/** A valid octal code string that is non-discrete (xx00) or one of SHARED_CODES. */
function isSharedCode(code) {
  return parseInt(code, 8) % 0o100 === 0 || SHARED_CODES.includes(code);
}

module.exports = { US_SPECIAL_RANGES, SHARED_CODES, isUsSpecialCode, isSharedCode };
