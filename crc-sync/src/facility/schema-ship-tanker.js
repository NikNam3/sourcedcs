'use strict';

// A ship's `tanker` in a facility file (optional; docs/adr/0225): the recovery tankers crc-sync flies from her. Without it she has none and
// the air plan offers none. Pure; schema-ships.js calls it.
//
//   "tanker": {
//     "orders": false,                      true: DCS is told. false: nothing is put on her deck
//     "type": "S-3B Tanker",                its DCS unit type
//     "aircraft": [                         as many as may be up at once, the first one first
//       { "side": "727", "callsign": "MAULER61", "mhz": 311.5, "tacan": { "channel": 10, "band": "X", "ident": "TKR" } } ] }    tacan or null
//
// The callsign is DCS's: a name, the number of its flight and its number in it. The aircraft appear on her deck in DCS only when she stands in the mission file.

const KEYS = Object.freeze(['orders', 'type', 'aircraft']);
const AIRCRAFT_KEYS = Object.freeze(['side', 'callsign', 'mhz', 'tacan']);
const TACAN_KEYS = Object.freeze(['channel', 'band', 'ident']);
const SIDE = /^\d{3}$/;
const CALLSIGN = /^[A-Z]{2,12}[1-9][1-9]$/;
const TYPE = /^[^\p{Cc}]+$/u; // it goes into the Lua as one line
const IDENT = /^[A-Z]{1,4}$/;
const MHZ = Object.freeze({ min: 225, max: 399.975 }); // military UHF
const CHANNELS = 126;

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** `at: carries exactly …`, or null. */
function keysProblem(at, o, keys) {
  if (!isPlainObject(o)) return `${at}: must be { ${keys.join(', ')} }`;
  const wrong = Object.keys(o).find(k => !keys.includes(k)) ?? keys.find(k => !Object.hasOwn(o, k));
  return wrong === undefined ? null : `${at}: carries exactly { ${keys.join(', ')} }, not so ${wrong}`;
}

function checkTacan(at, tacan) {
  if (tacan === null) return null;
  const problem = keysProblem(at, tacan, TACAN_KEYS);
  if (problem) return problem;
  if (!Number.isInteger(tacan.channel) || tacan.channel < 1 || tacan.channel > CHANNELS) return `${at}.channel: must be 1 to ${CHANNELS}`;
  if (!['X', 'Y'].includes(tacan.band)) return `${at}.band: must be X or Y`;
  return IDENT.test(tacan.ident) ? null : `${at}.ident: must be up to 4 upper-case letters`;
}

function checkOne(at, one) {
  const problem = keysProblem(at, one, AIRCRAFT_KEYS);
  if (problem) return problem;
  if (!SIDE.test(one.side)) return `${at}.side: must be three digits`;
  if (!CALLSIGN.test(one.callsign)) return `${at}.callsign: must be a name and two digits, like MAULER61`;
  if (!(Number.isFinite(one.mhz) && one.mhz >= MHZ.min && one.mhz <= MHZ.max)) return `${at}.mhz: must be ${MHZ.min} to ${MHZ.max}`;
  return checkTacan(`${at}.tacan`, one.tacan);
}

/** @returns {string|null} the first problem of `tanker`, or null (also without one) */
function checkTanker(at, tanker) {
  if (tanker === undefined) return null;
  const problem = keysProblem(at, tanker, KEYS);
  if (problem) return problem;
  const { orders, type, aircraft } = tanker;
  if (typeof orders !== 'boolean') return `${at}.orders: must be true or false`;
  if (typeof type !== 'string' || !TYPE.test(type)) return `${at}.type: must be a DCS unit type`;
  if (!Array.isArray(aircraft) || aircraft.length < 1 || aircraft.length > 9) return `${at}.aircraft: must be a list of 1 to 9`;
  for (const [i, one] of aircraft.entries()) { const p = checkOne(`${at}.aircraft[${i}]`, one); if (p) return p; }
  const twice = ['side', 'callsign'].find(k => new Set(aircraft.map(a => a[k])).size !== aircraft.length);
  return twice ? `${at}.aircraft: one ${twice} is named twice` : null;
}

module.exports = { checkTanker };
