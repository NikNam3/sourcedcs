// The DCS map projection for tests: DCS x (north) / z (east) metres to WGS84 lat/lon, the Transverse Mercator inverse of
// tools/miztoyaml/projection.py (dcs_to_latlon). SYRIA is a copy of the SOT `theaters` record's tm and terrainExtent for
// Syria (sot/tests/theaters.test.ts SYRIA; pydcs syria.py bounds): crc-sync's run-time code reads it from the SOT, never
// from here.

export const SYRIA = Object.freeze({
  tm: Object.freeze({ lon0: 39, fe: 282801.0, fn: -3879866.0, k0: 0.9996 }),
  terrainExtent: Object.freeze({ xMin: -320000, xMax: 300000, zMin: -579986, zMax: 579998 }),
});

const A = 6378137.0;
const F = 1 / 298.257223563;
const E2 = 2 * F - F * F;
const EP2 = E2 / (1 - E2);
const rad = (d) => d * Math.PI / 180;
const deg = (r) => r * 180 / Math.PI;

/** @returns {[number, number]} [lat, lon] in degrees of the DCS point (x, z) under the theater's `tm` */
export function dcsToLatLon(tm, x, z) {
  const E = z - tm.fe;
  const N = x - tm.fn;
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const mu = (N / tm.k0) / (A * (1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256));
  const phi1 = mu
    + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu)
    + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu)
    + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const sp = Math.sin(phi1); const tp = Math.tan(phi1); const cp = Math.cos(phi1);
  const N1 = A / Math.sqrt(1 - E2 * sp ** 2);
  const T1 = tp ** 2; const C1 = EP2 * cp ** 2;
  const R1 = A * (1 - E2) / (1 - E2 * sp ** 2) ** 1.5;
  const D = E / (N1 * tm.k0);
  const lat = phi1 - (N1 * tp / R1) * (D ** 2 / 2
    - (5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * EP2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * EP2 - 3 * C1 ** 2) * D ** 6 / 720);
  const lon = rad(tm.lon0) + (D
    - (1 + 2 * T1 + C1) * D ** 3 / 6
    + (5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * EP2 + 24 * T1 ** 2) * D ** 5 / 120) / cp;
  return [deg(lat), deg(lon)];
}

/**
 * Points `insideM` metres inside each edge of the map rectangle, every `stepM` metres along it.
 * @returns {Array<{ edge: 'N'|'E'|'S'|'W', lat: number, lon: number }>}
 */
export function pointsInsideEdges({ tm, terrainExtent: r }, insideM, stepM) {
  const out = [];
  const along = (from, to) => {
    const list = [];
    for (let v = from + insideM; v <= to - insideM; v += stepM) list.push(v);
    list.push(to - insideM);
    return list;
  };
  for (const z of along(r.zMin, r.zMax)) {
    out.push({ edge: 'N', ...ll(dcsToLatLon(tm, r.xMax - insideM, z)) });
    out.push({ edge: 'S', ...ll(dcsToLatLon(tm, r.xMin + insideM, z)) });
  }
  for (const x of along(r.xMin, r.xMax)) {
    out.push({ edge: 'W', ...ll(dcsToLatLon(tm, x, r.zMin + insideM)) });
    out.push({ edge: 'E', ...ll(dcsToLatLon(tm, x, r.zMax - insideM)) });
  }
  return out;
}

const ll = ([lat, lon]) => ({ lat, lon });
