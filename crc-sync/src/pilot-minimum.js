'use strict';

// The lowest altitude the pilot of a simulated aircraft takes: 1,000 ft above the ground around it (14 CFR 91.177 a 2). Its pilot
// refuses a lower one (traffic/limits.js), and the automatic Center gives none (automation/arrival-picture.js). Pure.

const { projectPos } = require('./geo.js');

const M_PER_NM = 1852;
const CLEAR_FT = 1000;
const AROUND_NM = 4;
const RING_NM = 0.5;    // between two rings looked at
const BEARING_DEG = 15;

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

/** The level its pilot keeps in place of the altitude the `vertical` fact assigns now, null where it flies that. */
const keptFt = (limited, vertical) => (limited?.altitude && limited.altitude.version === vertical.version ? limited.altitude.keepFt : null);

module.exports = { floorFtAt, keptFt };
