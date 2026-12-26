'use strict';

// How far the coast is, out of DCS's own terrain heights (docs/adr/0133, 0221): the lookup `coastNm` (flight-runtime/lookups.js) and
// a ship's sea chart (sea-chart.js). Pure: it is handed the grid the TerrainStore has loaded.
//
// In DCS's heights the sea is 0. So a sample that is not 0 is land, below the sea or above it, and the coast is every sample of
// land with sea beside it. Good to about half the grid's spacing: 0.15 NM with the 500 m grid. Two errors are known, both small:
// flat land that rounds to 0 m counts as sea (salt lakes and river mouths, with the land round them still found), and an
// island smaller than the spacing can be missed.

const NM_PER_DEGREE = 60;
const RAD = Math.PI / 180;

/** The columns of a row's coast, by row. */
function coastRows({ rows, cols }, heights) {
  const isSea = (r, c) => r >= 0 && c >= 0 && r < rows && c < cols && heights[r * cols + c] === 0;
  return Array.from({ length: rows }, (_, r) => {
    const out = [];
    for (let c = 0; c < cols; c++) {
      if (heights[r * cols + c] !== 0 && (isSea(r - 1, c) || isSea(r + 1, c) || isSea(r, c - 1) || isSea(r, c + 1))) out.push(c);
    }
    return Int32Array.from(out);
  });
}

/** The distance in columns from `x` to the nearest of a sorted row, Infinity for an empty one. */
function nearestIn(row, x) {
  let lo = 0;
  let hi = row.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (row[mid] < x) lo = mid + 1; else hi = mid; }
  return Math.min(lo < row.length ? row[lo] - x : Infinity, lo > 0 ? x - row[lo - 1] : Infinity);
}

/**
 * @param {{ header, heights }|null} grid terrain-grid.js's; null while no terrain is loaded
 * @returns {{ coastNm(lat, lon): number|null }} 0 over land; null outside the grid, where the grid ends nearer than the coast it
 *   shows, and everywhere without a grid
 */
function createSea(grid) {
  if (!grid) return { coastNm: () => null };
  const { header, heights } = grid;
  const { latMin, lonMin, latStep, lonStep, rows, cols } = header;
  const coast = coastRows(header, heights);
  const rowNm = latStep * NM_PER_DEGREE;

  function coastNm(lat, lon) {
    const y = (lat - latMin) / latStep;
    const x = (lon - lonMin) / lonStep;
    if (!(y >= 0 && x >= 0 && y <= rows - 1 && x <= cols - 1)) return null;
    const near = Math.round(y);
    if (heights[near * cols + Math.round(x)] !== 0) return 0;
    const colNmAt = (row) => lonStep * NM_PER_DEGREE * Math.cos((lat + latMin + row * latStep) / 2 * RAD);
    const edgeNm = Math.min(y * rowNm, (rows - 1 - y) * rowNm, x * colNmAt(near), (cols - 1 - x) * colNmAt(near));
    let best = edgeNm;
    let isFound = false;
    const look = (row) => {
      if (row < 0 || row >= rows) return;
      const nm = Math.hypot((row - y) * rowNm, nearestIn(coast[row], x) * colNmAt(row));
      if (nm < best) { best = nm; isFound = true; }
    };
    for (let k = 0; (k - 1) * rowNm < best; k++) { look(near + k); if (k) look(near - k); }
    return isFound ? best : null;
  }
  return { coastNm };
}

module.exports = { createSea };
