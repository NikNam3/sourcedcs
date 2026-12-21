'use strict';

// `npm run terrain:surface`: samples DCS's land.getSurfaceType on a fine lat/lon grid over one small box (an airfield)
// and writes it as one JSON file. It is the raw material a field's taxiway centrelines are traced from by hand
// (docs/wip/STATE-MODEL-PLAN-S4-ALERTS.md, open point B): DCS reports its paved airfield surfaces as RUNWAY (5).
// Run by a human against a DCS server they chose, like terrain:build; never by crc-sync. A box of a few kilometres at
// 5 m is under a million samples: no resume, a failed run is run again.

const fs = require('fs');
const { planGrid } = require('../../src/terrain-grid');
const { surfaceLua, parseSurface } = require('./lua');
const { fmtDuration } = require('./build-core');

const FORMAT = 'dcs-surface-1';
const DEFAULTS = { spacingM: 5, chunkPoints: 8000, pauseMs: 500, retries: 3, retryBaseMs: 5000 };

/** `--box latMin,lonMin,latMax,lonMax`: the south-west corner, then the north-east one. */
function parseBox(v) {
  const parts = String(v).split(',').map((p) => (p.trim() === '' ? NaN : Number(p)));
  if (parts.length !== 4 || !parts.every(Number.isFinite)) throw new Error(`--box must be four numbers latMin,lonMin,latMax,lonMax (got ${v})`);
  const [latMin, lonMin, latMax, lonMax] = parts;
  if (!(latMin < latMax && lonMin < lonMax)) throw new Error('--box is the south-west corner, then the north-east one');
  return { latMin, lonMin, latMax, lonMax };
}

/**
 * @param {object} o
 * @param {(lua:string)=>Promise<any>} o.evalLua
 * @param {string} o.theater @param {{latMin:number, lonMin:number, latMax:number, lonMax:number}} o.box
 * @param {string} o.out the file to write; an existing one is refused
 * @param {number} [o.spacingM] @param {number} [o.chunkPoints] @param {number} [o.pauseMs]
 * @param {(ms:number)=>Promise<void>} [o.sleep] @param {()=>number} [o.now] @param {(line:string)=>void} [o.print]
 */
async function sampleSurface(o) {
  const spacingM = o.spacingM ?? DEFAULTS.spacingM;
  const chunkPoints = o.chunkPoints ?? DEFAULTS.chunkPoints;
  const pauseMs = o.pauseMs ?? DEFAULTS.pauseMs;
  const retries = o.retries ?? DEFAULTS.retries;
  const retryBaseMs = o.retryBaseMs ?? DEFAULTS.retryBaseMs;
  const sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = o.now || (() => Date.now());
  const print = o.print || ((l) => process.stdout.write(`${l}\n`));
  const { evalLua, theater, box, out } = o;
  if (!(spacingM > 0 && spacingM <= 50)) throw new Error('--spacing must be metres, more than 0 and at most 50');
  if (fs.existsSync(out)) throw new Error(`${out} already exists: delete it to sample again`);

  const plan = planGrid({ latMin: box.latMin, latMax: box.latMax, lonMin: box.lonMin, lonMax: box.lonMax }, spacingM);
  const { rows, cols } = plan;
  const rowsPerChunk = Math.max(1, Math.floor(chunkPoints / cols));
  print(`${theater} box at ${spacingM} m: ${rows} x ${cols} = ${rows * cols} samples, ${Math.ceil(rows / rowsPerChunk)} Evals, ${pauseMs} ms between`);

  const started = now();
  const parts = [];
  for (let row0 = 0; row0 < rows; row0 += rowsPerChunk) {
    const n = Math.min(rowsPerChunk, rows - row0);
    const lua = surfaceLua(plan, row0, n);
    for (let attempt = 0; ; attempt++) {
      try { parts.push(parseSurface(await evalLua(lua), { theater, row0, rows: n, cols })); break; } catch (e) {
        if (/not \S+: stopped/.test(e.message) || attempt >= retries) throw new Error(`${e.message} (row ${row0}; run the command again)`);
        const wait = retryBaseMs * 2 ** attempt;
        print(`chunk at row ${row0} failed (${e.message}); retry ${attempt + 1} of ${retries} in ${fmtDuration(wait)}`);
        await sleep(wait);
      }
    }
    print(`${Math.min(rows, row0 + n)}/${rows} rows`);
    if (row0 + n < rows && pauseMs > 0) await sleep(pauseMs);
  }

  const types = parts.join('');
  const counts = {};
  for (const ch of types) counts[ch] = (counts[ch] || 0) + 1;
  const file = { format: FORMAT, theater, spacingM, ...plan, sampledAt: new Date(now()).toISOString(), types };
  fs.writeFileSync(out, JSON.stringify(file));
  print(`done: ${out} in ${fmtDuration(now() - started)}; samples per type ${JSON.stringify(counts)} (5 = paved)`);
  return { file: out, rows, cols, counts };
}

module.exports = { sampleSurface, parseBox, DEFAULTS, FORMAT };
