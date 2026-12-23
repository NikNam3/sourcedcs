'use strict';

// Latitude and longitude onto a DCS map: Transverse Mercator on WGS84 with the constants of the theater's SOT record (`tm`:
// lon0, fe, fn, k0). DCS's x is north, its z east, metres. Pure. Snyder, Map Projections, eq. 8-9 to 8-13; the way back is in
// tests/helpers/dcs-tm.mjs.

const RAD = Math.PI / 180;
const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);

/** Metres along the meridian from the equator. */
const meridianM = (phi) => A * ((1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256) * phi
  - (3 * E2 / 8 + 3 * E2 ** 2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * phi)
  + (15 * E2 ** 2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * E2 ** 3 / 3072) * Math.sin(6 * phi));

/** @param {{ lon0, fe, fn, k0 }} tm @returns {{ x: number, z: number }} DCS metres */
function toMap(tm, lat, lon) {
  const phi = lat * RAD;
  const cos = Math.cos(phi);
  const T = Math.tan(phi) ** 2;
  const C = EP2 * cos ** 2;
  const a = (lon - tm.lon0) * RAD * cos;
  const n = A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
  const east = tm.k0 * n * (a + (1 - T + C) * a ** 3 / 6 + (5 - 18 * T + T ** 2 + 72 * C - 58 * EP2) * a ** 5 / 120);
  const north = tm.k0 * (meridianM(phi) + n * Math.tan(phi) * (a ** 2 / 2 + (5 - T + 9 * C + 4 * C ** 2) * a ** 4 / 24
    + (61 - 58 * T + T ** 2 + 600 * C - 330 * EP2) * a ** 6 / 720));
  return { x: north + tm.fn, z: east + tm.fe };
}

module.exports = { toMap };
