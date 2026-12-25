'use strict';

// What the pilot of a simulated aircraft cannot do as told (docs/adr/0214; AIM 4-4-12, P/CG UNABLE), decided once for each
// instruction, when it comes: a speed beyond what its type flies, an altitude less than 1,000 ft above the ground around it
// (14 CFR 91.177 a 2). It then keeps the speed or the level it has until the next instruction, and says so (voices/phrases.js). Pure.
//   Limited { speed: { version, keepKt, limitKt, limitMach, isMax }, altitude: { version, keepFt, floorFt } }
//     `version` of the fact it looked at; `keepKt` true airspeed and `keepFt` null: flown as told; the limit it says, null with none

const { projectPos } = require('../geo.js');
const { trueOfIndicated, trueOfMach } = require('../airspeed.js');

const M_PER_NM = 1852;
const CLEAR_FT = 1000;
const AROUND_NM = 4;
const RING_NM = 0.5;    // between two rings looked at
const BEARING_DEG = 15;
const LOW_FT = 10_000;  // above it an aircraft flies clean, not slower than `CLEAN_KT` (local)
const CLEAN_KT = 200;

/** The lowest altitude clear of the ground around the place, null where no ground is known. */
function floorFtAt({ lat, lon }, groundFt) {
  let highest = groundFt(lat, lon);
  for (let nm = RING_NM; nm <= AROUND_NM; nm += RING_NM) {
    for (let brg = 0; brg < 360; brg += BEARING_DEG) {
      const ft = groundFt(...projectPos(lat, lon, brg, nm * M_PER_NM));
      if (ft !== null && (highest === null || ft > highest)) highest = ft;
    }
  }
  return highest === null ? null : highest + CLEAR_FT;
}

/** The limit the speed breaks, `{ limitKt, limitMach, isMax }`, or null. "Or greater" is not too slow, "or less" not too fast. */
function speedLimit({ kt, mach, mod }, levelFt, { minKt, maxKt, maxMach }) {
  const asked = mach === null ? trueOfIndicated(kt, levelFt) : trueOfMach(mach, levelFt);
  const lowest = levelFt > LOW_FT ? Math.max(CLEAN_KT, minKt) : minKt;
  const max = (limit) => ({ limitKt: null, limitMach: null, ...limit, isMax: true });
  if (mod !== '-' && kt !== null && kt > maxKt) return max({ limitKt: maxKt });
  if (mod !== '-' && asked > trueOfMach(maxMach, levelFt)) return max({ limitMach: maxMach });
  if (mod !== '+' && asked < trueOfIndicated(lowest, levelFt)) return { limitKt: lowest, limitMach: null, isMax: false };
  return null;
}

function speedOn(ac, { version, values: { kt, mach, mod = null } }, env) {
  const limits = env.limitsOf?.(ac) ?? null;
  const limit = limits === null || (kt === null && mach === null) ? null : speedLimit({ kt, mach, mod }, ac.levelFt, limits);
  return { version, keepKt: limit ? ac.kt : null, limitKt: null, limitMach: null, isMax: false, ...limit };
}

function altitudeOn(ac, { version }, altFt, env) {
  const floorFt = altFt === null || !env.groundFt ? null : floorFtAt(ac, env.groundFt);
  const isLow = floorFt !== null && altFt < floorFt;
  return { version, keepFt: isLow ? ac.levelFt : null, floorFt: isLow ? floorFt : null };
}

/**
 * @param {object} ac fly.js's Aircraft @param {object|null} facts its flight's
 * @param {number|null} altFt the altitude they assign (flight/cleared-path.js)
 * @param {{ limitsOf?: (ac) => { minKt, maxKt, maxMach }|null, groundFt?: (lat, lon) => number|null }} env
 * @returns {object} its Limited now, the same object while nothing new was said
 */
function limitedOn(ac, facts, altFt, env) {
  const { speed, vertical } = facts ?? {};
  const had = ac.limited ?? null;
  const isOld = (key, fact) => had !== null && had[key]?.version === fact?.version;
  if (isOld('speed', speed) && isOld('altitude', vertical)) return had;
  return { speed: !speed ? undefined : isOld('speed', speed) ? had.speed : speedOn(ac, speed, env),
    altitude: !vertical ? undefined : isOld('altitude', vertical) ? had.altitude : altitudeOn(ac, vertical, altFt, env) };
}

/** What the aircraft flies of `path`: `keepKt` true airspeed in place of a speed it cannot fly, its level in place of an altitude. */
function flyable(path, { speed, altitude }) {
  const slow = (speed?.keepKt ?? null) === null ? path : { ...path, kt: null, mach: null, keepKt: speed.keepKt };
  return (altitude?.keepFt ?? null) === null ? slow : { ...slow, altFt: altitude.keepFt };
}

module.exports = { limitedOn, flyable };
