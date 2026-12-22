'use strict';

/* A synthetic DCS terrain cache (crc-sync docs/adr/0133) in the harness's terrain directory, which is kept across resets
 * (harness-env.js KEEP). crc-sync reads it at mission load, so a spec writes it before its fake DCS loads the mission (a
 * beforeAll registered ahead of useFakeDcs, or before startFakeDcs) and removes it in afterAll. Outside the box a sight
 * line leaves the grid and fails open, exactly as with no cache. */

const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const syncRequire = createRequire(path.join(__dirname, '..', '..', '..', 'crc-sync', 'package.json'));
const { planGrid, encodeGrid, cacheFileName, FORMAT } = syncRequire('./src/terrain-grid.js');

const SPACING_M = 1000;
const fileOf = (theater) => path.join(process.env.E2E_STATE_DIR, 'terrain', cacheFileName(theater, SPACING_M));

/**
 * Writes the grid over `box` ({ latMin, latMax, lonMin, lonMax }), each post `heightM(lat, lon)` metres.
 * @returns {string} the file, for removeTerrainGrid
 */
function writeTerrainGrid(box, heightM, { theater = 'Syria' } = {}) {
  const plan = planGrid(box, SPACING_M);
  const heights = new Int16Array(plan.rows * plan.cols);
  for (let r = 0; r < plan.rows; r++) for (let c = 0; c < plan.cols; c++) {
    heights[r * plan.cols + c] = Math.round(heightM(plan.latMin + r * plan.latStep, plan.lonMin + c * plan.lonStep));
  }
  const file = fileOf(theater);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodeGrid({ format: FORMAT, theater, spacingM: SPACING_M, ...plan, builtAt: '2026-10-21T00:00:00.000Z', dcsVersion: 'e2e' }, heights));
  return file;
}

function removeTerrainGrid(file) {
  if (file) fs.rmSync(file, { force: true });
}

module.exports = { writeTerrainGrid, removeTerrainGrid };
