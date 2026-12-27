'use strict';

// What an aircraft crc-sync flies from a ship is called, in her facility file: common to schema-ship-tanker.js and schema-ship-rescue.js. Pure. Each answers the first
// problem as text, or null.
//   keysProblem(at, o, keys)      it carries exactly these
//   checkFlown(at, { orders, type })     `orders` true: DCS is told · its DCS unit type
//   checkNamed(at, { side, callsign, mhz })    three digits · DCS's callsign: a name, the number of its flight and its number in it · military UHF

const SIDE = /^\d{3}$/;
const CALLSIGN = /^[A-Z]{2,12}[1-9][1-9]$/;
const TYPE = /^[^\p{Cc}]+$/u; // it goes into the Lua as one line
const MHZ = Object.freeze({ min: 225, max: 399.975 });

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function keysProblem(at, o, keys) {
  if (!isPlainObject(o)) return `${at}: must be { ${keys.join(', ')} }`;
  const wrong = Object.keys(o).find(k => !keys.includes(k)) ?? keys.find(k => !Object.hasOwn(o, k));
  return wrong === undefined ? null : `${at}: carries exactly { ${keys.join(', ')} }, not so ${wrong}`;
}

function checkFlown(at, { orders, type }) {
  if (typeof orders !== 'boolean') return `${at}.orders: must be true or false`;
  return typeof type === 'string' && TYPE.test(type) ? null : `${at}.type: must be a DCS unit type`;
}

function checkNamed(at, { side, callsign, mhz }) {
  if (!SIDE.test(side)) return `${at}.side: must be three digits`;
  if (!CALLSIGN.test(callsign)) return `${at}.callsign: must be a name and two digits, like MAULER61`;
  return Number.isFinite(mhz) && mhz >= MHZ.min && mhz <= MHZ.max ? null : `${at}.mhz: must be ${MHZ.min} to ${MHZ.max}`;
}

module.exports = { keysProblem, checkFlown, checkNamed };
