'use strict';

/* Flat-earth geometry for the try-out's pilots: good to a few metres around one airfield, and to a degree at 60 NM. */

const RAD = Math.PI / 180;
const NM_PER_DEG = 60;

const norm = (deg) => ((deg % 360) + 360) % 360;
/** Signed turn from `a` to `b`, -180..180. */
const turn = (a, b) => ((b - a + 540) % 360) - 180;

/** `p` moved `nm` along `deg` (true). */
function ahead(p, deg, nm) {
  return { lat: p.lat + (nm * Math.cos(deg * RAD)) / NM_PER_DEG,
    lon: p.lon + (nm * Math.sin(deg * RAD)) / (NM_PER_DEG * Math.cos(p.lat * RAD)) };
}

function to(a, b) {
  const north = (b.lat - a.lat) * NM_PER_DEG;
  const east = (b.lon - a.lon) * NM_PER_DEG * Math.cos(a.lat * RAD);
  return { nm: Math.hypot(north, east), deg: norm(Math.atan2(east, north) / RAD) };
}

module.exports = { norm, turn, ahead, to };
