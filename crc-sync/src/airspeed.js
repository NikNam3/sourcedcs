'use strict';

// The airspeed a pilot is told, as the true airspeed the aircraft then flies: indicated knots or a Mach number (7110.65
// 5-7-1) at a flight level. Pure, the standard atmosphere; position and instrument errors are left out.

const { ISA_T0, ISA_L, ISA_EXP, H_TROP, ISA_G, ISA_R } = require('./altimetry');

const M_PER_FT = 0.3048;
const SOUND_SEA_KT = 661.47; // the speed of sound at sea level

function airAt(levelFt) {
  const altM = levelFt * M_PER_FT;
  const tempK = ISA_T0 - ISA_L * Math.min(altM, H_TROP);
  const low = (tempK / ISA_T0) ** ISA_EXP;
  const pressure = altM <= H_TROP ? low : low * Math.exp(-ISA_G * (altM - H_TROP) / (ISA_R * tempK));
  return { pressure, soundKt: SOUND_SEA_KT * Math.sqrt(tempK / ISA_T0) };
}

/** @param {number} kt indicated @param {number} levelFt @returns {number} knots true */
function trueOfIndicated(kt, levelFt) {
  const { pressure, soundKt } = airAt(levelFt);
  const impact = (1 + 0.2 * (kt / SOUND_SEA_KT) ** 2) ** 3.5 - 1;
  return soundKt * Math.sqrt(5 * ((impact / pressure + 1) ** (2 / 7) - 1));
}

/** @param {number} mach @param {number} levelFt @returns {number} knots true */
const trueOfMach = (mach, levelFt) => mach * airAt(levelFt).soundKt;

module.exports = { trueOfIndicated, trueOfMach };
