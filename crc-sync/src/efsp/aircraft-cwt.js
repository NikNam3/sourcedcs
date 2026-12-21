'use strict';

// The FAA's Consolidated Wake Turbulence category (CWT, A-I) by ICAO type designator (STATE-MODEL-PLAN-S4-ALERTS
// Task 18): what ATPA's wake minima are read by (alerts/wake-minima.js, JO 7110.65 TBL 5-5-4). Block 3 keeps the ICAO
// WTC (aircraft-data.js WAKE_BY_TYPE, H134); this is a sibling table with the same keys, and a guard test fails on a
// designator WAKE_BY_TYPE knows and this does not.
//
// QUOTED: every row from FAA Order JO 7360.1K Appendix A, the "CWT" column (faa.gov FAA_Order_JO_7360.1K_Aircraft_Type_
// Designators.pdf, sha256 64a709bf…0c8fe, read 2026-12-21). A type not here has no CWT: ATPA does not monitor it.

const CWT_BY_TYPE = Object.freeze({
  // fighters and attack
  F16: 'G', A10: 'G', F4: 'G', F5: 'H', F14: 'G', F15: 'G', F18H: 'G', F18S: 'G', F22: 'G', F35: 'G', F86: 'G',
  F117: 'G', A4: 'H', HAR: 'G', MG19: 'H', MG21: 'H', MG23: 'H', MG29: 'G', MG31: 'G', SU24: 'G', SU25: 'G',
  SU27: 'G', MIR2: 'H', MRF1: 'H', FC1: 'H', E2: 'G', C2: 'G', S3: 'G',
  // transports, tankers, bombers
  C130: 'F', AN26: 'F', K35R: 'C', B763: 'C', B762: 'C', DC10: 'C', C17: 'C', C5M: 'B', B742: 'B', B52: 'D', B1: 'D',
  E3TF: 'D', E3CF: 'D', A400: 'D', IL76: 'D', T160: 'D', TU95: 'D', A388: 'A',
  // helicopters
  H60: 'H', H64: 'H', H47: 'G', MI8: 'H', MI24: 'H', KA50: 'H', UH1: 'I', GAZL: 'I',
  // trainers, light and unmanned
  T38: 'I', MG15: 'I', L39: 'I', C101: 'I', M339: 'I', YK52: 'I', P51: 'I', SPIT: 'I', TEX2: 'I', Q1: 'I', Q9: 'I',
});

/** @returns {string|null} the CWT letter of an ICAO designator, null for one without */
const cwtOf = (designator) => CWT_BY_TYPE[designator] ?? null;

module.exports = { CWT_BY_TYPE, cwtOf };
